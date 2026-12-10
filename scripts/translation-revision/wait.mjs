// Waits until every batch of work/batches.json has ended (polls once a minute), then prints their state.
//   node wait.mjs [--max-min 720]

import { batchStatus } from './llm.mjs';
import { readJson, wpath } from './lib.mjs';

const i = process.argv.indexOf('--max-min');
const until = Date.now() + (i < 0 ? 720 : Number(process.argv[i + 1])) * 60_000;
for (;;) {
  const batches = readJson(wpath('batches.json'), {});
  const open = [];
  for (const [name, b] of Object.entries(batches)) {
    if (b.booked) continue;
    const st = await batchStatus(b.id).catch((e) => ({ status: `error ${e.message}` }));
    if (st.status !== 'ended') open.push(`${name}: ${st.status} ${JSON.stringify(st.counts ?? {})}`);
  }
  if (!open.length) {
    console.log('all batches ended');
    break;
  }
  if (Date.now() > until) {
    console.log(`still open:\n${open.join('\n')}`);
    break;
  }
  await new Promise((r) => setTimeout(r, 60_000));
}
