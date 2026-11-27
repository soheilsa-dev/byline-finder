// Saves page HTML posted from the browser: POST /save?i=<n>  (localhost only, benchmark helper)
import { createServer } from 'http'; import { writeFileSync, mkdirSync } from 'fs';
mkdirSync('bench/html', { recursive: true });
createServer((req, res) => {
  let body = ''; req.on('data', c => body += c); req.on('end', () => {
    const i = new URL(req.url, 'http://x').searchParams.get('i');
    if (i) writeFileSync(`bench/html/${i.padStart(2, '0')}.html`, body);
    res.writeHead(200, { 'Access-Control-Allow-Origin': '*' }); res.end('ok ' + body.length);
  });
}).listen(8765, '127.0.0.1');
