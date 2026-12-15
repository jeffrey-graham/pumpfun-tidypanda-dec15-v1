// Entrypoint for CurveHazard under agent-fun/replay/v2 (Node 22, zero dependencies).

import readline from 'node:readline';
import { createCurveHazardStrategy, type BatchMsg, type HelloMsg } from './strategy.ts';

async function main(): Promise<void> {
  const strategy = createCurveHazardStrategy();
  const rl = readline.createInterface({
    input: process.stdin,
    crlfDelay: Infinity,
  });

  for await (const rawLine of rl) {
    if (!rawLine) continue;
    const msg = JSON.parse(rawLine) as { type: string };
    if (msg.type === 'hello') {
      strategy.onHello(msg as HelloMsg);
    } else if (msg.type === 'batch') {
      const reply = strategy.onBatch(msg as BatchMsg);
      const out = `${JSON.stringify(reply)}\n`;
      if (!process.stdout.write(out)) {
        await new Promise<void>((resolve) => process.stdout.once('drain', resolve));
      }
    } else if (msg.type === 'done') {
      break;
    }
  }
}

await main();
