import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

// Support both workspace layout (wiki_rpg.html) and repo layout (index.html)
const htmlCandidates = [
  path.join(rootDir, 'wiki_rpg.html'),
  path.join(rootDir, 'index.html')
];
const htmlPath = htmlCandidates.find(p => fs.existsSync(p));
if (!htmlPath) {
  console.error('ERROR: Could not find wiki_rpg.html or index.html in project root.');
  process.exit(1);
}

const html = fs.readFileSync(htmlPath, 'utf8');
const scriptMatch = html.match(/<script>\r?\n([\s\S]*?)\r?\n<\/script>/);
if (!scriptMatch) {
  console.error('ERROR: Could not extract inline <script> from', htmlPath);
  process.exit(1);
}
const code = scriptMatch[1];

// Extract pure NLP / question-builder logic from the app
const stopBlock = code.match(/const STOP_WORDS = new Set\(\[[\s\S]*?\]\);/)?.[0];
const genBlock = code.match(/const GENERIC_WORDS = new Set\(\[[\s\S]*?\]\);/)?.[0];
const nlpBlock = code.match(/function escapeRegExp[\s\S]*?function buildFactQuestion[\s\S]*?\n  \}/)?.[0];

if (!stopBlock || !genBlock || !nlpBlock) {
  console.error('ERROR: Failed to extract NLP functions from', htmlPath);
  process.exit(1);
}

const sb = {
  state: { lang: 'de' },
  console
};
vm.createContext(sb);
vm.runInContext(stopBlock + '\n' + genBlock + '\n' + nlpBlock, sb);

// 60 diverse real German Wikipedia articles (science, AI/tech, history, geo, culture, hyphenated/paren titles)
const TEST_TITLES = [
  'Sonnensystem',
  'Photosynthese',
  'Römisches Reich',
  'Künstliche Intelligenz',
  'Quantenphysik',
  'Schwarzes Loch',
  'Plattentektonik',
  'Kaffee',
  'Eiffelturm',
  'Albert Einstein',
  'Google Gemini',
  'ChatGPT',
  'Python (Programmiersprache)',
  'JavaScript',
  'Internet',
  'Wikipedia',
  'DNA',
  'Evolution',
  'Mensch',
  'Herz',
  'Gehirn',
  'Erde',
  'Mars (Planet)',
  'Mond',
  'Milchstraße',
  'Urknall',
  'Relativitätstheorie',
  'Atom',
  'Elektron',
  'Wasser',
  'Sauerstoff',
  'Kohlenstoff',
  'Diamant',
  'Gold',
  'Vulcan',
  'Vulkan',
  'Erdbeben',
  'Tsunami',
  'Klimawandel',
  'Regenwald',
  'Ozean',
  'Berlin',
  'Deutschland',
  'Europa',
  'Japan',
  'Ägypten',
  'Pyramide',
  'Antike',
  'Mittelalter',
  'Renaissance',
  'Buchdruck',
  'Dampfmaschine',
  'Elektrizität',
  'Laser',
  'Schach',
  'Fußball',
  'Musik',
  'Klavier',
  'Leonardo da Vinci',
  'Marie Curie'
];

const UA = 'WikiQuest-QA-Validator/1.0 (https://github.com/polito761/wiki-rpg)';

async function fetchJson(url) {
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json();
}

function chunk(arr, size) {
  const out = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

async function fetchArticlesBatch(titles, fullArticle = false) {
  const results = new Map();
  for (const batch of chunk(titles, 15)) {
    const params = new URLSearchParams({
      action: 'query',
      format: 'json',
      prop: 'extracts|links',
      explaintext: '1',
      exintro: fullArticle ? '0' : '1',
      pllimit: '40',
      plnamespace: '0',
      redirects: '1',
      titles: batch.join('|')
    });
    const data = await fetchJson(`https://de.wikipedia.org/w/api.php?${params}`);
    const pages = data.query?.pages || {};
    for (const p of Object.values(pages)) {
      if (!p || p.missing || !p.extract || p.extract.length < 180) continue;
      const links = (p.links || [])
        .map(l => l.title)
        .filter(t => t && !/Begriffsklärung|Liste /i.test(t) && t.length >= 3 && t.length <= 45);
      results.set(p.title, {
        title: p.title,
        extract: p.extract,
        links
      });
    }
  }
  return results;
}

// Validation regexes (intentionally STRICT, independent of generator's own regexes!)
const CONTEXTLESS_START_RE = /^(?:Ebenfalls|Zudem|Darüber hinaus|Außerdem|Dieser|Diese|Dieses|Er|Sie|Es|Dazu|Daher|Deshalb|Ferner|Weiterhin|Somit|Jedoch|Allerdings)\b/i;

const SYNONYM_PAREN_AFTER_BLANK_RE = /(?:___|\?\?\?)\s*\([^)]*(?:synonym|syn\.|engl\.|englisch|ipa|aussprache|lautschrift|auch\b|früher|ehemals|kurz für|abk\.|lat\.|lateinisch|altgriechisch|griechisch|frz\.|französisch|also known as|formerly|pronounced)[^)]*\)/i;

const ROBOT_TEMPLATE_RE = /dieses thema ist/i;

const EXTRA_GENERIC = new Set([
  'planet', 'stadt', 'land', 'fluss', 'berg', 'meer', 'jahr', 'zeit', 'mensch',
  'system', 'modell', 'theorie', 'sprache', 'programmiersprache', 'geschichte',
  'reich', 'krieg', 'insel', 'kunst', 'musik', 'sport', 'spiel', 'buch',
  'film', 'werk', 'form', 'teil', 'bereich', 'gruppe', 'name', 'begriff',
  'prozent', 'meter', 'wissenschaft', 'physik', 'chemie', 'biologie', 'technik'
]);

function significantTitleWords(title) {
  const base = title.replace(/\s*\(.*?\)\s*/g, ' ').trim();
  const stop = new Set([
    'der', 'die', 'das', 'den', 'dem', 'des', 'ein', 'eine', 'einen', 'einem', 'einer',
    'und', 'oder', 'von', 'vom', 'für', 'mit', 'auf', 'aus', 'bei', 'über', 'unter', 'nach',
    'the', 'and', 'for', 'with', 'from', 'into'
  ]);
  return base
    .split(/[\s\-–/,:;]+/)
    .map(w => w.replace(/[^A-Za-zÄÖÜäöüß0-9]/g, ''))
    .filter(w => {
      if (w.length <= 3) return false;
      const low = w.toLowerCase();
      return !stop.has(low) && !EXTRA_GENERIC.has(low);
    });
}

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function checkSelfLeak(text, title) {
  if (!text) return null;
  const base = title.replace(/\s*\(.*?\)\s*/g, ' ').trim();
  if (base.length > 3 && new RegExp(`\\b${escapeRe(base)}\\b`, 'i').test(text)) {
    return `exact title "${base}"`;
  }
  const words = significantTitleWords(title);
  for (const w of words) {
    if (new RegExp(`\\b${escapeRe(w)}\\b`, 'i').test(text)) {
      return `title word "${w}"`;
    }
  }
  return null;
}

function checkDuplicateOptions(q) {
  if (!Array.isArray(q.options) || q.options.length < 2) return null;
  const seen = [];
  for (let i = 0; i < q.options.length; i++) {
    const raw = String(q.options[i] || '').trim();
    const norm = raw.toLowerCase();
    for (let j = 0; j < seen.length; j++) {
      if (seen[j].norm === norm) {
        return `exact duplicate options: "${seen[j].raw}" === "${raw}"`;
      }
      if (q.type === 'who' && sb.titlesReferToSameConcept(seen[j].raw, raw)) {
        return `same-concept options: "${seen[j].raw}" vs "${raw}"`;
      }
    }
    seen.push({ raw, norm });
  }
  return null;
}

function validateQuestion(q, violations) {
  const ctx = `${q.articleTitle} [${q.type}]`;
  const textsToCheck = [];
  if (q.quote) textsToCheck.push({ label: 'quote', text: q.quote });
  if (q.type === 'fact' && Array.isArray(q.options)) {
    q.options.forEach((opt, i) => textsToCheck.push({ label: `option[${i}]`, text: opt }));
  }

  for (const { label, text } of textsToCheck) {
    // Rule 2: Synonym-Leak
    const synMatch = text.match(SYNONYM_PAREN_AFTER_BLANK_RE);
    if (synMatch) {
      violations.push({ rule: 'SYNONYM_LEAK', ctx, detail: `${label}: "${synMatch[0]}"` });
    }

    // Rule 3: Contextless sentence starters
    if (CONTEXTLESS_START_RE.test(text.trim())) {
      violations.push({ rule: 'CONTEXTLESS_STARTER', ctx, detail: `${label}: "${text.slice(0, 75)}"` });
    }

    // Rule 4: Robot templates
    if (ROBOT_TEMPLATE_RE.test(text)) {
      violations.push({ rule: 'ROBOT_TEMPLATE', ctx, detail: `${label}: "${text.slice(0, 90)}"` });
    }

    // Rule 6: Too many blanks (shredded sentences like "___ ist gemäß der Definition ___ Initiative ___")
    const blankCount = (text.match(/___/g) || []).length;
    if (blankCount > 2) {
      violations.push({ rule: 'TOO_MANY_BLANKS', ctx, detail: `${label} has ${blankCount}x "___": "${text.slice(0, 100)}"` });
    }
    const whoBlankCount = (text.match(/\?\?\?/g) || []).length;
    if (whoBlankCount > 2) {
      violations.push({ rule: 'TOO_MANY_BLANKS', ctx, detail: `${label} has ${whoBlankCount}x "???": "${text.slice(0, 100)}"` });
    }
  }

  // Rule 1: Self-Leak (for Who Am I, TF when statement belongs to target article, and Fact correct option)
  if (q.type === 'who') {
    const leak = checkSelfLeak(q.quote, q.articleTitle);
    if (leak) violations.push({ rule: 'SELF_LEAK', ctx, detail: `quote leaks ${leak}: "${q.quote.slice(0, 90)}"` });
  } else if (q.type === 'tf' && q.tfIsTrue) {
    const leak = checkSelfLeak(q.quote, q.articleTitle);
    if (leak) violations.push({ rule: 'SELF_LEAK', ctx, detail: `true statement leaks ${leak}: "${q.quote.slice(0, 90)}"` });
  } else if (q.type === 'fact') {
    const leak = checkSelfLeak(q.answer, q.articleTitle);
    if (leak) violations.push({ rule: 'SELF_LEAK', ctx, detail: `answer leaks ${leak}: "${q.answer.slice(0, 90)}"` });
    // Also ensure NO wrong option leaks the target article title!
    if (Array.isArray(q.options)) {
      q.options.forEach((opt, i) => {
        if (opt === q.answer) return;
        const oLeak = checkSelfLeak(opt, q.articleTitle);
        if (oLeak) violations.push({ rule: 'FACT_DISTRACTOR_LEAK', ctx, detail: `option[${i}] leaks ${oLeak}: "${opt.slice(0, 90)}"` });
      });
    }
  }

  // Rule 8: Vague "Wer bin ich?" starters ("Der Begriff...", "Er...", "Das Wort...")
  if (q.type === 'who' && /^(?:der\s+begriff|das\s+wort|dieser\s+begriff|die\s+bezeichnung|er|sie|es)\b/i.test((q.quote || '').trim())) {
    violations.push({ rule: 'VAGUE_WHO', ctx, detail: `quote: "${q.quote.slice(0, 80)}"` });
  }

  // Rule 5: Duplicate options
  const dup = checkDuplicateOptions(q);
  if (dup) {
    violations.push({ rule: 'DUPLICATE_OPTIONS', ctx, detail: dup });
  }

  // Rule 7: Cloze POS/ending consistency (all 4 options must share the same grammatical word category)
  if (q.type === 'cloze' && Array.isArray(q.options) && q.options.length === 4) {
    const cats = new Set(q.options.map(o => sb.getWordCategory(o)));
    if (cats.size > 1) {
      violations.push({
        rule: 'CLOZE_POS_MISMATCH',
        ctx,
        detail: `Mixed categories [${[...cats].join(', ')}] in options [${q.options.join(', ')}]`
      });
    }
  }
}

const fakeT = {
  thisTopic: 'dieses Thema',
  promptCloze: t => `Lückentext zu „${t}“`,
  promptWho: () => 'Wer bin ich?',
  promptTf: t => `Gehört diese Aussage zu „${t}“?`,
  promptFact: t => `Welche Aussage trifft auf „${t}“ zu?`,
  tfTrue: 'Ja, passt',
  tfFalse: 'Nein, falsch',
  tfRevealTrue: t => `Ja, aus „${t}“.`,
  tfRevealFalse: t => `Nein, nicht aus „${t}“.`
};

async function main() {
  console.log(`Loaded generator from: ${path.relative(rootDir, htmlPath)}`);

  // Synthetic sanity check: stopwords must never be masked & multi-word titles must not shred sentences
  const stopCheckSample = 'KI in der Produktion ist neben Vernetzung und moderner Robotik als dritte große Säule der Digitalen Initiative anzusehen.';
  const stopCheckMasked = sb.maskWithBlank(stopCheckSample, 'KI in der Produktion');
  if ((stopCheckMasked.match(/___/g) || []).length > 2) {
    console.error('FAIL: [TOO_MANY_BLANKS] Synthetic multi-word masking shredded sentence:', stopCheckMasked);
    process.exit(1);
  }
  const stopOnlyMasked = sb.maskWithBlank('Das ist eine Frage mit in und von für den Test.', 'der die das in im von und für zu mit auf bei als ist ein eine');
  if (stopOnlyMasked.includes('___')) {
    console.error('FAIL: [STOPWORD_MASKED] Stopwords were masked:', stopOnlyMasked);
    process.exit(1);
  }
  if (/Tastatur:\s*1–4/.test(html)) {
    console.error('FAIL: [UI_JUNK] Keyboard hint footer still present in HTML!');
    process.exit(1);
  }
  const adjCloze = sb.buildClozeQuestion(
    'Die Technik gilt als dritte große Säule der Digitalen Medizin.',
    'Medizin',
    ['Aufgaben', 'Denken', 'Maschinenlernen', 'Entwicklung', 'Systeme'],
    'medium',
    fakeT
  );
  if (adjCloze && adjCloze.answer === 'Digitalen') {
    console.error('FAIL: [CLOZE_POS_MISMATCH] Attributive adjective "Digitalen" before noun "Medizin" was picked as cloze blank!');
    process.exit(1);
  }
  const vagueWho = sb.buildWhoQuestion('Der Begriff beschreibt ein modernes Verfahren der Informatik und Robotik.', 'Robotik', ['KI', 'Code', 'Java'], 'medium', fakeT);
  if (vagueWho !== null) {
    console.error('FAIL: [VAGUE_WHO] Accepted vague "Der Begriff..." sentence for Who Am I!');
    process.exit(1);
  }
  const datCheck = sb.buildClozeQuestion(
    'Die Entwicklung in heutigem Tempo prägt unsere Wirtschaft nachhaltig.',
    'Wirtschaft',
    ['Zukunft', 'Herkunft', 'Ankunft', 'Auskunft'],
    'medium',
    fakeT
  );
  if (datCheck && datCheck.options.some(o => o === 'Zukunft')) {
    console.error('FAIL: [GENUS_MISMATCH] Feminine "Zukunft" offered after masc/neut dative "heutigem"!', datCheck.options);
    process.exit(1);
  }
  const synEngl = sb.maskWithBlank('Das System (engl. für intelligent agent) analysiert Daten.', 'System');
  if (/\(engl\.\s*für/i.test(synEngl)) {
    console.error('FAIL: [SYNONYM_LEAK] (engl. für ...) left after ___:', synEngl);
    process.exit(1);
  }

  console.log(`Fetching ${TEST_TITLES.length} real German Wikipedia articles...`);

  const articleMap = await fetchArticlesBatch(TEST_TITLES, false);
  const articles = [...articleMap.values()];
  console.log(`Fetched ${articles.length} valid articles. Fetching related distractor pool...`);

  // Gather a realistic pool of related extracts from links
  const allLinks = [...new Set(articles.flatMap(a => a.links.slice(0, 4)))].slice(0, 120);
  const relatedMap = await fetchArticlesBatch(allLinks, false);

  const violations = [];
  let totalQuestions = 0;
  const counts = { cloze: 0, who: 0, tf: 0, fact: 0 };

  for (const article of articles) {
    const relatedBundle = [];
    const kwPool = [...sb.extractKeywords(article.extract, article.title, false)];
    for (const l of article.links) {
      const rel = relatedMap.get(l);
      if (!rel) continue;
      const sents = sb.extractRawSentences(rel.extract, true);
      for (const s of sents.slice(0, 3)) {
        relatedBundle.push({ title: rel.title, raw: s });
      }
      kwPool.push(...sb.extractKeywords(rel.extract, rel.title, true));
    }

    let rawSents = sb.extractRawSentences(article.extract, false);
    if (rawSents.length < 3) rawSents = sb.extractRawSentences(article.extract, true);

    for (const sent of rawSents.slice(0, 8)) {
      const qCloze = sb.buildClozeQuestion(sent, article.title, kwPool, 'medium', fakeT);
      const qWho = sb.buildWhoQuestion(sent, article.title, article.links, 'medium', fakeT);
      const qTf = sb.buildTfQuestion(sent, article.title, relatedBundle, 'medium', fakeT, article.extract);
      const qFact = sb.buildFactQuestion(sent, article.title, relatedBundle, 'medium', fakeT, article.extract);

      for (const q of [qCloze, qWho, qTf, qFact]) {
        if (!q) continue;
        totalQuestions++;
        counts[q.type] = (counts[q.type] || 0) + 1;
        validateQuestion(q, violations);
      }
    }
  }

  console.log(`\nValidated ${totalQuestions} generated questions across ${articles.length} real Wikipedia articles:`);
  console.log(`  cloze: ${counts.cloze}, who: ${counts.who}, tf: ${counts.tf}, fact: ${counts.fact}`);

  if (violations.length > 0) {
    const byRule = {};
    for (const v of violations) {
      byRule[v.rule] = (byRule[v.rule] || 0) + 1;
    }
    console.error(`\nFAILED: ${violations.length} violation(s) found!`);
    console.error('Summary by rule:', JSON.stringify(byRule));
    for (const v of violations.slice(0, 40)) {
      console.error(`  [${v.rule}] ${v.ctx} -> ${v.detail}`);
    }
    if (violations.length > 40) {
      console.error(`  ... and ${violations.length - 40} more violation(s).`);
    }
    process.exit(1);
  }

  console.log('\nPASS: 0 violations found across all rules!');
}

main().catch(err => {
  console.error('VALIDATOR ERROR:', err);
  process.exit(1);
});
