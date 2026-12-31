import schedule from 'node-schedule';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

// node-schedule is patched (patches/node-schedule.patch) to run on
// cron-parser 5. Without its recurrence check, cron jobs only fire once.
describe('patched node-schedule', () => {
  it('keeps firing a cron job after its first run', async () => {
    let runs = 0;

    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(
        () => reject(new Error(`job ran ${runs} time(s)`)),
        5000
      );
      const job = schedule.scheduleJob('* * * * * *', () => {
        runs += 1;
        if (runs === 2) {
          clearTimeout(timeout);
          job.cancel();
          resolve();
        }
      });
    });

    assert.equal(runs, 2);
  });

  it('returns null for an invalid cron expression', () => {
    assert.equal(
      schedule.scheduleJob('not a schedule', () => undefined),
      null
    );
  });
});
