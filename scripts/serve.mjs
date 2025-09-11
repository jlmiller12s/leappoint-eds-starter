import http from 'http';
import { createReadStream, promises as fs } from 'fs';
import path from 'path';
import url from 'url';
import dotenv from 'dotenv';
import OpenAI from 'openai';

const __dirname = path.dirname(url.fileURLToPath(import.meta.url));
dotenv.config();
const projectRoot = path.resolve(__dirname, '..');
const outRoot = path.resolve(projectRoot, 'out');
const roots = [outRoot, projectRoot];
const port = process.env.PORT ? Number(process.env.PORT) : 5173;

const mime = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
};

function send(res, status, headers, body) {
  res.writeHead(status, headers);
  if (body) res.end(body);
  else res.end();
}

const server = http.createServer(async (req, res) => {
  try {
    const parsed = url.parse(req.url || '/', true);
    let pathname = decodeURIComponent(parsed.pathname || '/');
    
    // API: simple chat proxy
    if (pathname === '/api/chat' && req.method === 'POST') {
      let body = '';
      req.on('data', (chunk) => { body += chunk; });
      req.on('end', async () => {
        try {
          const { prompt, messages = [] } = JSON.parse(body || '{}');
          const apiKey = process.env.OPENAI_API_KEY || process.env.OPENAI_API_TOKEN || '';
          if (!apiKey) {
            send(res, 200, { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*' }, JSON.stringify({ reply: 'AI chat is not configured. Add OPENAI_API_KEY to your .env and restart the server.' }));
            return;
          }
          const client = new OpenAI({ apiKey });
          const chat = await client.chat.completions.create({
            model: 'gpt-4o-mini',
            messages: [
              { role: 'system', content: 'You are a helpful assistant for LeapPoint EDS, an AI-powered content management platform. Be concise and helpful.' },
              ...messages,
              { role: 'user', content: String(prompt || '').slice(0, 4000) },
            ],
            temperature: 0.4,
            max_tokens: 300,
          });
          const reply = chat.choices?.[0]?.message?.content || 'No reply.';
          send(res, 200, { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*' }, JSON.stringify({ reply }));
        } catch (e) {
          const status = e?.status || e?.response?.status;
          const code = e?.code || e?.response?.data?.error?.code;
          let reply = 'Sorry, something went wrong while contacting the AI service.';
          if (status === 401) reply = 'Your OpenAI API key is invalid. Update OPENAI_API_KEY in .env and restart.';
          else if (status === 429 || code === 'insufficient_quota') reply = 'Your OpenAI quota is exceeded. Add credit or switch keys, then restart the server.';
          else if (!process.env.OPENAI_API_KEY && !process.env.OPENAI_API_TOKEN) reply = 'AI chat is not configured. Add OPENAI_API_KEY to .env and restart the server.';
          // eslint-disable-next-line no-console
          console.error('Chat API error:', status, code, e?.message);
          send(res, 200, { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*' }, JSON.stringify({ reply }));
        }
      });
      return;
    }
    
    // Handle CORS preflight for API
    if (pathname === '/api/chat' && req.method === 'OPTIONS') {
      res.writeHead(200, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
      });
      res.end();
      return;
    }
    if (pathname.endsWith('/')) pathname += 'index.html';
    const candidatePaths = roots.map((r) => path.resolve(r, '.' + pathname));
    let filePath = null;
    let stat = null;
    for (const candidate of candidatePaths) {
      // eslint-disable-next-line no-await-in-loop
      const s = await fs.stat(candidate).catch(() => null);
      if (s && s.isFile()) {
        filePath = candidate;
        stat = s;
        break;
      }
    }

    if (!filePath || !stat) {
      const notFound = path.resolve(outRoot, '404.html');
      const nfStat = await fs.stat(notFound).catch(() => null);
      if (nfStat && nfStat.isFile()) {
        res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
        createReadStream(notFound).pipe(res);
        return;
      }
      send(res, 404, { 'Content-Type': 'text/plain; charset=utf-8' }, 'Not Found');
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    const type = mime[ext] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': type });
    createReadStream(filePath).pipe(res);
  } catch (err) {
    send(res, 500, { 'Content-Type': 'text/plain; charset=utf-8' }, 'Internal Server Error');
  }
});

server.listen(port, () => {
  // eslint-disable-next-line no-console
  console.log(`Serving ${outRoot} (and falling back to project root) at http://localhost:${port}/`);
});


