// Pretends to be the panel's agent address: node scripts/fake-panel.mjs [port] [status]
// Prints one line for each report it gets and answers with <status> (204).
// The first time the agent asks what to do, it asks for the list of people.
import { createServer } from 'node:http';

const [port = '8080', status = '204'] = process.argv.slice(2);

let asked = false;
createServer(async (request, response) => {
  if (request.url === '/agent/v1/next') {
    if (asked) return setTimeout(() => response.writeHead(204).end(), 25_000);
    asked = true;
    return response.end(JSON.stringify({ op: 'people.list', id: '0b6e2c1a-1111-4222-8333-444455557777', args: { group: 'team', search: '', offset: 0, limit: 50 } }));
  }
  let body = '';
  for await (const chunk of request) body += chunk;
  const report = JSON.parse(body);
  if (request.url === '/agent/v1/result') {
    console.log(`result ${report.id} ok=${report.reply.ok} people=${report.reply.result?.people?.length}`);
    return response.writeHead(204).end();
  }
  console.log(`${request.method} ${request.url} token=${request.headers.authorization === `Bearer ${process.env.TOKEN}`} ${report.error ?? `${report.environment} components=${report.components.length}`}`);
  response.writeHead(Number(status)).end();
}).listen(Number(port), () => console.log(`fake panel on ${port}`));
