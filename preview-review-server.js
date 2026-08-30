'use strict';

// Local deterministic review harness. This file is outside the Netlify publish
// directory and is not part of the preview deployment package.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

process.env.ADVISOR_MOCK_MODE = 'true';
process.env.ADVISOR_LIVE_MODE = 'false';
process.env.ADVISOR_ALLOWED_ORIGINS = 'http://127.0.0.1:4174';

const { handler } = require('./netlify/functions/advisor.js');

const siteRoot = path.join(__dirname, 'site');
const port = 4174;
const mimeTypes = {
  '.css': 'text/css; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
};

const readBody = (request) => new Promise((resolve, reject) => {
  let body = '';
  request.setEncoding('utf8');
  request.on('data', (chunk) => { body += chunk; });
  request.on('end', () => resolve(body));
  request.on('error', reject);
});

const server = http.createServer(async (request, response) => {
  if (request.url === '/.netlify/functions/advisor') {
    const result = await handler({
      httpMethod: request.method,
      headers: request.headers,
      body: await readBody(request),
      isBase64Encoded: false,
    });
    response.writeHead(result.statusCode, result.headers);
    response.end(result.body);
    return;
  }

  const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
  const requestedPath = pathname === '/' ? '/index.html' : pathname;
  const filePath = path.resolve(siteRoot, `.${requestedPath}`);
  if (!filePath.startsWith(`${siteRoot}${path.sep}`) || !fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    response.end('Not found');
    return;
  }

  response.writeHead(200, {
    'Content-Type': mimeTypes[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
    'Cache-Control': 'no-store',
    'X-Robots-Tag': 'noindex, nofollow',
  });
  fs.createReadStream(filePath).pipe(response);
});

server.listen(port, '127.0.0.1', () => {
  console.log(`LaxFinder Advisor preview review (mock mode): http://127.0.0.1:${port}`);
});
