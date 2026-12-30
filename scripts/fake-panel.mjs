// Pretends to be the panel's agent address: node scripts/fake-panel.mjs [port] [status]
// Prints one line for each report it gets and answers with <status> (204).
import { createServer } from 'node:http';

const [port = '8080', status = '204'] = process.argv.slice(2);

createServer(async (request, response) => {
  let body = '';
  for await (const chunk of request) body += chunk;
  const report = JSON.parse(body);
  console.log(`${request.method} ${request.url} token=${request.headers.authorization === `Bearer ${process.env.TOKEN}`} ${report.error ?? `${report.environment} components=${report.components.length}`}`);
  response.writeHead(Number(status)).end();
}).listen(Number(port), () => console.log(`fake panel on ${port}`));
