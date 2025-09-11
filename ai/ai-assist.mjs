import { readFile, writeFile, mkdir } from 'fs/promises';
import path from 'path';
import process from 'process';
import dotenv from 'dotenv';
import OpenAI from 'openai';
import { JSDOM } from 'jsdom';

dotenv.config();

function createOpenAIClient() {
  const apiKey = process.env.OPENAI_API_KEY || process.env.OPENAI_API_TOKEN || '';
  if (!apiKey) return null;
  return new OpenAI({ apiKey });
}

async function generateWithOpenAI(prompt) {
  const client = createOpenAIClient();
  if (!client) return null;
  try {
    const completion = await client.chat.completions.create({
      model: 'gpt-4o-mini',
      messages: [
        { role: 'system', content: 'You are a concise web content assistant. Respond with plain text, no markdown.' },
        { role: 'user', content: prompt },
      ],
      temperature: 0.5,
      max_tokens: 400,
    });
    return completion.choices?.[0]?.message?.content?.trim() || null;
  } catch (error) {
    return null;
  }
}

function deriveAltFromFilename(src) {
  const file = path.basename((src || '').split('?')[0].split('#')[0]);
  const base = file.replace(/\.[^.]+$/, '');
  return base.replace(/[-_]+/g, ' ').trim() || 'Image';
}

async function enhanceAltAttributes(dom) {
  const document = dom.window.document;
  const images = Array.from(document.querySelectorAll('img'));
  if (images.length === 0) return { updated: 0 };

  const targets = images.filter((img) => !img.hasAttribute('alt') || !String(img.getAttribute('alt')).trim());
  if (targets.length === 0) return { updated: 0 };

  const contextText = document.body?.textContent?.replace(/\s+/g, ' ').trim().slice(0, 2000) || '';
  const list = targets.map((img, index) => `${index + 1}. src=${img.getAttribute('src') || ''}`).join('\n');

  const prompt = `Generate short, descriptive alt text (max 12 words) for each image below, based on the surrounding page context.\nPage context: ${contextText}\nImages:\n${list}\nReturn one alt per line in order, no numbering, no quotes.`;
  const ai = await generateWithOpenAI(prompt);

  let alts = [];
  if (ai) {
    alts = ai.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  }
  let updated = 0;
  targets.forEach((img, i) => {
    const alt = alts[i] || deriveAltFromFilename(img.getAttribute('src') || '');
    img.setAttribute('alt', alt);
    updated += 1;
  });
  return { updated };
}

async function enhanceSEO(dom) {
  const document = dom.window.document;
  const head = document.querySelector('head') || document.createElement('head');
  if (!head.parentNode) document.documentElement.insertBefore(head, document.body || null);

  const bodyText = document.body?.textContent?.replace(/\s+/g, ' ').trim().slice(0, 3000) || '';
  const existingTitle = document.querySelector('title')?.textContent?.trim() || '';
  const existingDesc = document.querySelector('meta[name="description"]')?.getAttribute('content') || '';

  const prompt = `Write an SEO-friendly HTML <title> (max 60 chars) and meta description (max 155 chars) for this page content.\nReturn as two lines: first the title, second the description.\nExisting title: ${existingTitle}\nExisting description: ${existingDesc}\nPage content: ${bodyText}`;
  const ai = await generateWithOpenAI(prompt);

  let titleText = existingTitle;
  let descriptionText = existingDesc;

  if (ai) {
    const lines = ai.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    if (lines[0]) titleText = lines[0].slice(0, 70);
    if (lines[1]) descriptionText = lines[1].slice(0, 180);
  } else {
    // Fallbacks
    titleText = existingTitle || (bodyText.split('.')[0] || 'Page');
    descriptionText = existingDesc || bodyText.slice(0, 155);
  }

  let titleEl = document.querySelector('title');
  if (!titleEl) {
    titleEl = document.createElement('title');
    head.appendChild(titleEl);
  }
  titleEl.textContent = titleText;

  let descEl = document.querySelector('meta[name="description"]');
  if (!descEl) {
    descEl = document.createElement('meta');
    descEl.setAttribute('name', 'description');
    head.appendChild(descEl);
  }
  descEl.setAttribute('content', descriptionText);

  return { updated: 2 };
}

async function addFAQ(dom) {
  const document = dom.window.document;
  const bodyText = document.body?.textContent?.replace(/\s+/g, ' ').trim().slice(0, 4000) || '';
  const prompt = `Create a short FAQ with 3 concise Q&A pairs based on this page.\nReturn plain text in the format:\nQ: ...\nA: ...\nQ: ...\nA: ...\nQ: ...\nA: ...`;
  const ai = await generateWithOpenAI(prompt + `\n\nPage content: ${bodyText}`);

  let pairs = [];
  if (ai) {
    const lines = ai.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    for (let i = 0; i < lines.length; i += 1) {
      if (lines[i].toLowerCase().startsWith('q:') && lines[i + 1]?.toLowerCase().startsWith('a:')) {
        pairs.push({ q: lines[i].slice(2).trim(), a: lines[i + 1].slice(2).trim() });
        i += 1;
      }
    }
  }
  if (pairs.length === 0) {
    pairs = [
      { q: 'What is this page about?', a: 'This page provides information related to its topic.' },
      { q: 'How can I contact support?', a: 'Use the contact options provided on the site.' },
      { q: 'Where can I learn more?', a: 'Browse other sections or resources linked here.' },
    ];
  }

  const container = document.createElement('section');
  container.setAttribute('id', 'faq');
  const heading = document.createElement('h2');
  heading.textContent = 'FAQ';
  container.appendChild(heading);
  const list = document.createElement('dl');
  pairs.forEach(({ q, a }) => {
    const dt = document.createElement('dt');
    dt.textContent = q;
    const dd = document.createElement('dd');
    dd.textContent = a;
    list.appendChild(dt);
    list.appendChild(dd);
  });
  container.appendChild(list);
  (document.body || document.documentElement).appendChild(container);
  return { updated: pairs.length * 2 + 2 };
}

async function main() {
  const [, , modeArg, inputPathArg] = process.argv;
  if (!modeArg) {
    console.error('Usage: node ai/ai-assist.mjs <alt|seo|faq> <html-file>');
    process.exit(1);
  }

  let inputPath = inputPathArg;
  if (!inputPath) {
    // Default to 404.html if present
    inputPath = '404.html';
  }
  const resolvedPath = path.resolve(process.cwd(), inputPath);
  const html = await readFile(resolvedPath, 'utf8');
  const dom = new JSDOM(html);

  let result = { updated: 0 };
  if (modeArg === 'alt') {
    result = await enhanceAltAttributes(dom);
  } else if (modeArg === 'seo') {
    result = await enhanceSEO(dom);
  } else if (modeArg === 'faq') {
    result = await addFAQ(dom);
  } else {
    console.error('Unknown mode. Use one of: alt, seo, faq');
    process.exit(1);
  }

  const output = dom.serialize();
  const relativeFromCwd = path.isAbsolute(inputPath)
    ? path.relative(process.cwd(), resolvedPath)
    : inputPath;
  const outPath = path.resolve(process.cwd(), 'out', relativeFromCwd);
  await mkdir(path.dirname(outPath), { recursive: true });
  await writeFile(outPath, output, 'utf8');
  console.log(`Wrote ${outPath} (${result.updated} changes)`);
}

main().catch((err) => {
  console.error(err?.message || String(err));
  process.exit(1);
});


