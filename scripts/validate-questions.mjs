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

const sb = { state: { lang: 'de' }, console };
vm.createContext(sb);
vm.runInContext(stopBlock + '\n' + genBlock + '\n' + nlpBlock, sb);

// 50 real German Wikipedia articles
const DE_TITLES = [
  'Sonnensystem', 'Photosynthese', 'Römisches Reich', 'Künstliche Intelligenz',
  'Quantenphysik', 'Schwarzes Loch', 'Plattentektonik', 'Kaffee', 'Eiffelturm',
  'Albert Einstein', 'Google Gemini', 'Python (Programmiersprache)', 'JavaScript',
  'Internet', 'Wikipedia', 'DNA', 'Evolution', 'Mensch', 'Herz', 'Gehirn',
  'Erde', 'Mars (Planet)', 'Mond', 'Milchstraße', 'Urknall', 'Relativitätstheorie',
  'Atom', 'Elektron', 'Wasser', 'Sauerstoff', 'Diamant', 'Gold', 'Vulkan',
  'Erdbeben', 'Tsunami', 'Klimawandel', 'Regenwald', 'Ozean', 'Berlin',
  'Deutschland', 'Europa', 'Japan', 'Ägypten', 'Antike', 'Mittelalter',
  'Renaissance', 'Buchdruck', 'Dampfmaschine', 'Elektrizität', 'Laser'
];

// 50 real English Wikipedia articles
const EN_TITLES = [
  'Solar System', 'Photosynthesis', 'Roman Empire', 'Artificial intelligence',
  'Quantum mechanics', 'Black hole', 'Plate tectonics', 'Coffee', 'Eiffel Tower',
  'Albert Einstein', 'Gemini (language model)', 'Python (programming language)', 'JavaScript',
  'Internet', 'Wikipedia', 'DNA', 'Evolution', 'Human', 'Heart', 'Brain',
  'Earth', 'Mars', 'Moon', 'Milky Way', 'Big Bang', 'Theory of relativity',
  'Atom', 'Electron', 'Water', 'Oxygen', 'Diamond', 'Gold', 'Volcano',
  'Earthquake', 'Tsunami', 'Climate change', 'Rainforest', 'Ocean', 'Berlin',
  'Germany', 'Europe', 'Japan', 'Egypt', 'Ancient history', 'Middle Ages',
  'Renaissance', 'Printing press', 'Steam engine', 'Electricity', 'Laser'
];

const UA = 'WikiQuest-QA-Validator/2.0 (https://github.com/polito761/wiki-rpg)';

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

async function fetchArticlesBatch(lang, titles) {
  const results = new Map();
  for (const batch of chunk(titles, 15)) {
    const params = new URLSearchParams({
      action: 'query',
      format: 'json',
      prop: 'extracts|links',
      explaintext: '1',
      exintro: '1',
      pllimit: '40',
      plnamespace: '0',
      redirects: '1',
      titles: batch.join('|')
    });
    const data = await fetchJson(`https://${lang}.wikipedia.org/w/api.php?${params}`);
    for (const p of Object.values(data.query?.pages || {})) {
      if (!p || p.missing || !p.extract || p.extract.length < 180) continue;
      const links = (p.links || [])
        .map(l => l.title)
        .filter(t => t && !/Begriffsklärung|disambiguation|Liste |List of /i.test(t) && t.length >= 3 && t.length <= 45);
      results.set(p.title, { title: p.title, extract: p.extract, links });
    }
  }
  return results;
}

const CONTEXTLESS_START_RE = /^(?:Ebenfalls|Zudem|Darüber hinaus|Außerdem|Dieser|Diese|Dieses|Er|Sie|Es|Dazu|Daher|Deshalb|Ferner|Weiterhin|Somit|Jedoch|Allerdings|Also|Furthermore|Moreover|Additionally|However|Therefore|Thus|This|These|Those|He|She|It|They)\b/i;

const SYNONYM_PAREN_AFTER_BLANK_RE = /(?:___|\?\?\?|________)\s*\([^)]*(?:synonym|syn\.|engl\.|englisch|ipa|aussprache|lautschrift|auch\b|früher|ehemals|kurz für|abk\.|lat\.|lateinisch|altgriechisch|griechisch|frz\.|französisch|also known as|formerly|pronounced)[^)]*\)/i;

const ROBOT_TEMPLATE_RE = /dieses thema ist|this topic is/i;

const VAGUE_WHO_RE = /^(?:der\s+begriff|das\s+wort|dieser\s+begriff|die\s+bezeichnung|er|sie|es|the\s+term|this\s+term|the\s+word|it|he|she|they)\b/i;

const EXTRA_GENERIC = new Set([
  'planet', 'stadt', 'land', 'fluss', 'berg', 'meer', 'jahr', 'zeit', 'mensch',
  'system', 'modell', 'theorie', 'sprache', 'programmiersprache', 'geschichte',
  'reich', 'krieg', 'insel', 'kunst', 'musik', 'sport', 'spiel', 'buch',
  'film', 'werk', 'form', 'teil', 'bereich', 'gruppe', 'name', 'begriff',
  'prozent', 'meter', 'wissenschaft', 'physik', 'chemie', 'biologie', 'technik',
  'city', 'country', 'river', 'mountain', 'year', 'time', 'human', 'model',
  'theory', 'language', 'programming', 'history', 'empire', 'island', 'science',
  'physics', 'chemistry', 'biology', 'technology', 'term', 'word', 'process'
]);

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function significantTitleWords(title) {
  const base = title.replace(/\s*\(.*?\)\s*/g, ' ').trim();
  const stop = new Set([
    'der', 'die', 'das', 'den', 'dem', 'des', 'ein', 'eine', 'einen', 'einem', 'einer',
    'und', 'oder', 'von', 'vom', 'für', 'mit', 'auf', 'aus', 'bei', 'über', 'unter', 'nach',
    'the', 'and', 'for', 'with', 'from', 'into', 'this', 'that', 'are', 'was'
  ]);
  return base
    .split(/[\s\-–/,:;]+/)
    .map(w => w.replace(/[^A-Za-zÄÖÜäöüß0-9]/g, ''))
    .filter(w => w.length > 3 && !stop.has(w.toLowerCase()) && !EXTRA_GENERIC.has(w.toLowerCase()));
}

function checkSelfLeak(text, title) {
  if (!text) return null;
  const base = title.replace(/\s*\(.*?\)\s*/g, ' ').trim();
  if (base.length > 3 && new RegExp(`(?<![a-zA-ZäöüßÄÖÜ0-9])${escapeRe(base)}(?![a-zA-ZäöüßÄÖÜ0-9])`, 'i').test(text)) {
    return `exact title "${base}"`;
  }
  for (const w of significantTitleWords(title)) {
    if (new RegExp(`(?<![a-zA-ZäöüßÄÖÜ0-9])${escapeRe(w)}(?![a-zA-ZäöüßÄÖÜ0-9])`, 'i').test(text)) {
      return `title word "${w}"`;
    }
  }
  return null;
}

function checkDuplicateOptions(q) {
  if (!Array.isArray(q.options) || q.options.length < 2) return null;
  const seen = [];
  for (const rawOpt of q.options) {
    const raw = String(rawOpt || '').trim();
    const norm = raw.toLowerCase();
    for (const prev of seen) {
      if (prev.norm === norm) return `exact duplicate: "${prev.raw}" === "${raw}"`;
      if (q.type === 'who' && sb.titlesReferToSameConcept(prev.raw, raw)) {
        return `same-concept options: "${prev.raw}" vs "${raw}"`;
      }
    }
    seen.push({ raw, norm });
  }
  return null;
}

function validateQuestion(q, lang, violations) {
  const ctx = `[${lang.toUpperCase()}] ${q.articleTitle} [${q.type}]`;
  const texts = [];
  if (q.quote) texts.push({ label: 'quote', text: q.quote });
  if (q.type === 'fact' && Array.isArray(q.options)) {
    q.options.forEach((opt, i) => texts.push({ label: `option[${i}]`, text: opt }));
  }

  for (const { label, text } of texts) {
    const synMatch = text.match(SYNONYM_PAREN_AFTER_BLANK_RE);
    if (synMatch) violations.push({ rule: 'SYNONYM_LEAK', ctx, detail: `${label}: "${synMatch[0]}"` });
    if (CONTEXTLESS_START_RE.test(text.trim())) violations.push({ rule: 'CONTEXTLESS_STARTER', ctx, detail: `${label}: "${text.slice(0, 75)}"` });
    if (ROBOT_TEMPLATE_RE.test(text)) violations.push({ rule: 'ROBOT_TEMPLATE', ctx, detail: `${label}: "${text.slice(0, 90)}"` });
    const blankCount = (text.match(/___/g) || []).length;
    if (blankCount > 2) violations.push({ rule: 'TOO_MANY_BLANKS', ctx, detail: `${label} has ${blankCount}x "___"` });
    const whoCount = (text.match(/\?\?\?/g) || []).length;
    if (whoCount > 2) violations.push({ rule: 'TOO_MANY_BLANKS', ctx, detail: `${label} has ${whoCount}x "???"` });
  }

  if (q.type === 'who') {
    const leak = checkSelfLeak(q.quote, q.articleTitle);
    if (leak) violations.push({ rule: 'SELF_LEAK', ctx, detail: `quote leaks ${leak}: "${q.quote.slice(0, 90)}"` });
    if (VAGUE_WHO_RE.test((q.quote || '').trim())) violations.push({ rule: 'VAGUE_WHO', ctx, detail: `quote: "${q.quote.slice(0, 80)}"` });
  } else if (q.type === 'tf' && q.tfIsTrue) {
    const leak = checkSelfLeak(q.quote, q.articleTitle);
    if (leak) violations.push({ rule: 'SELF_LEAK', ctx, detail: `true statement leaks ${leak}: "${q.quote.slice(0, 90)}"` });
  } else if (q.type === 'fact') {
    const leak = checkSelfLeak(q.answer, q.articleTitle);
    if (leak) violations.push({ rule: 'SELF_LEAK', ctx, detail: `answer leaks ${leak}: "${q.answer.slice(0, 90)}"` });
    (q.options || []).forEach((opt, i) => {
      if (opt === q.answer) return;
      const oLeak = checkSelfLeak(opt, q.articleTitle);
      if (oLeak) violations.push({ rule: 'FACT_DISTRACTOR_LEAK', ctx, detail: `option[${i}] leaks ${oLeak}` });
    });
  }

  const dup = checkDuplicateOptions(q);
  if (dup) violations.push({ rule: 'DUPLICATE_OPTIONS', ctx, detail: dup });

  if (q.type === 'cloze' && Array.isArray(q.options) && q.options.length === 4) {
    const isYearQ = q.options.every(o => /^\d{4}$/.test(o));
    if (!isYearQ) {
      const cats = new Set(q.options.map(o => sb.getWordCategory(o)));
      if (cats.size > 1) {
        violations.push({ rule: 'CLOZE_POS_MISMATCH', ctx, detail: `Mixed categories [${[...cats].join(', ')}] in [${q.options.join(', ')}]` });
      }
      if (lang === 'en') {
        const mArt = (q.quote || '').match(/(?<![a-zA-Z])(a|an)\s+________/i);
        if (mArt) {
          const art = mArt[1].toLowerCase();
          for (const o of q.options) {
            const v = sb.startsWithVowelSound(o);
            if ((art === 'an' && !v) || (art === 'a' && v)) {
              violations.push({ rule: 'EN_ARTICLE_MISMATCH', ctx, detail: `"${art} ________" with option "${o}"` });
            }
          }
        }
      }
    }
  }
}

const makeFakeT = lang => lang === 'de'
  ? { thisTopic: 'dieses Thema', promptCloze: t => `Lückentext zu „${t}“`, promptWho: () => 'Wer bin ich?', promptTf: t => `Gehört diese Aussage zu „${t}“?`, promptFact: t => `Welche Aussage trifft auf „${t}“ zu?`, tfTrue: 'Ja', tfFalse: 'Nein', tfRevealTrue: t => t, tfRevealFalse: t => t }
  : { thisTopic: 'this topic', promptCloze: t => `Fill in the blank for "${t}"`, promptWho: () => 'Who am I?', promptTf: t => `Does this statement belong to "${t}"?`, promptFact: t => `Which statement matches "${t}"?`, tfTrue: 'True', tfFalse: 'False', tfRevealTrue: t => t, tfRevealFalse: t => t };

function runSyntheticChecks() {
  sb.state.lang = 'de';
  const deStop = sb.maskWithBlank('Das ist eine Frage mit in und von für den Test.', 'der die das in von und für zu mit als ein eine');
  if (deStop.includes('___')) throw new Error(`[STOPWORD_MASKED] DE stopwords masked: ${deStop}`);

  const multiDe = sb.maskWithBlank('KI in der Produktion ist neben Vernetzung und moderner Robotik als dritte große Säule der Digitalen Initiative anzusehen.', 'KI in der Produktion');
  if ((multiDe.match(/___/g) || []).length > 2) throw new Error(`[TOO_MANY_BLANKS] DE multi-word shredded: ${multiDe}`);

  const synDe = sb.maskWithBlank('Das System (engl. für intelligent agent) analysiert Daten.', 'System');
  if (/\(engl\.\s*für/i.test(synDe)) throw new Error(`[SYNONYM_LEAK] DE (engl. für ...) leaked: ${synDe}`);

  const adjCloze = sb.buildClozeQuestion('Die Technik gilt als dritte große Säule der Digitalen Medizin.', 'Medizin', ['Aufgaben', 'Denken', 'Maschinenlernen'], 'medium', makeFakeT('de'));
  if (adjCloze && adjCloze.answer === 'Digitalen') throw new Error('[CLOZE_POS_MISMATCH] DE adjective "Digitalen" picked as blank');

  const datCheck = sb.buildClozeQuestion('Die Entwicklung in heutigem Tempo prägt unsere Wirtschaft nachhaltig.', 'Wirtschaft', ['Zukunft', 'Herkunft', 'Ankunft', 'Auskunft'], 'medium', makeFakeT('de'));
  if (datCheck && datCheck.options.includes('Zukunft')) throw new Error('[GENUS_MISMATCH] DE feminine "Zukunft" after "heutigem"');

  const vagueDe = sb.buildWhoQuestion('Der Begriff beschreibt ein modernes Verfahren der Informatik.', 'Informatik', ['KI', 'Code', 'Java'], 'medium', makeFakeT('de'));
  if (vagueDe !== null) throw new Error('[VAGUE_WHO] DE vague "Der Begriff..." accepted');

  sb.state.lang = 'en';
  const enStop = sb.maskWithBlank('The system is a test for an app with and to of in on.', 'the a an of in on for to and with as is are');
  if (enStop.includes('___')) throw new Error(`[STOPWORD_MASKED] EN stopwords masked: ${enStop}`);

  const synEn = sb.maskWithBlank('The device (also known as smart gadget) measures pressure.', 'device');
  if (/also known as/i.test(synEn)) throw new Error(`[SYNONYM_LEAK] EN (also known as ...) leaked: ${synEn}`);

  const vagueEn = sb.buildWhoQuestion('The term refers to a scientific concept in modern physics.', 'Physics', ['Math', 'Energy', 'Light'], 'medium', makeFakeT('en'));
  if (vagueEn !== null) throw new Error('[VAGUE_WHO] EN vague "The term..." accepted');

  const enArt = sb.buildClozeQuestion('The researchers built an algorithm for fast sorting.', 'Sorting', ['engine', 'island', 'object', 'system', 'device', 'module'], 'medium', makeFakeT('en'));
  if (enArt && enArt.options.some(o => !sb.startsWithVowelSound(o))) {
    throw new Error(`[EN_ARTICLE_MISMATCH] EN "an ________" allowed consonant-start option: ${enArt.options.join(', ')}`);
  }

  if (/Tastatur:\s*1–4/.test(html)) throw new Error('[UI_JUNK] Keyboard hint footer still present');
}

async function runLanguage(lang, titles, violations, totalCounts) {
  sb.state.lang = lang;
  const fakeT = makeFakeT(lang);
  console.log(`\n[${lang.toUpperCase()}] Fetching ${titles.length} real Wikipedia articles...`);
  const articleMap = await fetchArticlesBatch(lang, titles);
  const articles = [...articleMap.values()];
  const allLinks = [...new Set(articles.flatMap(a => a.links.slice(0, 4)))].slice(0, 120);
  const relatedMap = await fetchArticlesBatch(lang, allLinks);

  const counts = { cloze: 0, who: 0, tf: 0, fact: 0 };
  let qCount = 0;

  for (const article of articles) {
    const relatedBundle = [];
    const kwPool = [...sb.extractKeywords(article.extract, article.title, lang === 'en')];
    for (const l of article.links) {
      const rel = relatedMap.get(l);
      if (!rel) continue;
      for (const s of sb.extractRawSentences(rel.extract, true).slice(0, 3)) {
        relatedBundle.push({ title: rel.title, raw: s });
      }
      kwPool.push(...sb.extractKeywords(rel.extract, rel.title, true));
    }

    let rawSents = sb.extractRawSentences(article.extract, false);
    if (rawSents.length < 3) rawSents = sb.extractRawSentences(article.extract, true);

    for (const sent of rawSents.slice(0, 6)) {
      const built = [
        sb.buildClozeQuestion(sent, article.title, kwPool, 'medium', fakeT),
        sb.buildWhoQuestion(sent, article.title, article.links, 'medium', fakeT),
        sb.buildTfQuestion(sent, article.title, relatedBundle, 'medium', fakeT, article.extract),
        sb.buildFactQuestion(sent, article.title, relatedBundle, 'medium', fakeT, article.extract)
      ];
      for (const q of built) {
        if (!q) continue;
        qCount++;
        counts[q.type]++;
        validateQuestion(q, lang, violations);
      }
    }
  }

  totalCounts.articles += articles.length;
  totalCounts.questions += qCount;
  console.log(`[${lang.toUpperCase()}] Validated ${qCount} questions across ${articles.length} articles (cloze: ${counts.cloze}, who: ${counts.who}, tf: ${counts.tf}, fact: ${counts.fact})`);
}

async function main() {
  console.log(`Loaded generator from: ${path.relative(rootDir, htmlPath)}`);
  runSyntheticChecks();
  console.log('Synthetic DE + EN structural checks: PASS');

  const violations = [];
  const totalCounts = { articles: 0, questions: 0 };
  await runLanguage('de', DE_TITLES, violations, totalCounts);
  await runLanguage('en', EN_TITLES, violations, totalCounts);

  console.log(`\nTOTAL: ${totalCounts.questions} generated questions across ${totalCounts.articles} real Wikipedia articles (DE + EN).`);

  if (violations.length > 0) {
    const byRule = {};
    for (const v of violations) byRule[v.rule] = (byRule[v.rule] || 0) + 1;
    console.error(`\nFAILED: ${violations.length} violation(s) found!`);
    console.error('Summary by rule:', JSON.stringify(byRule));
    for (const v of violations.slice(0, 40)) {
      console.error(`  [${v.rule}] ${v.ctx} -> ${v.detail}`);
    }
    if (violations.length > 40) console.error(`  ... and ${violations.length - 40} more.`);
    process.exit(1);
  }

  console.log('PASS: 0 violations found across all DE & EN rules!');
}

main().catch(err => {
  console.error('VALIDATOR ERROR:', err);
  process.exit(1);
});
