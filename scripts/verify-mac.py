"""Test a locally built release, including real offline DanKS inference."""
import argparse
import os
from pathlib import Path
import subprocess
import tempfile


CHECK = """
'use strict';
const assert = require('node:assert/strict');
const {startModel} = require('./v2/ai');
(async () => {
  const model = startModel(process.env.HOME);
  try {
    assert(await model.ready && model.enabled, 'Missing Core or DanKS');
    const hand = [0, 13, 12, 53];
    const single = (c, rank) => ({type: 'single', rank, cards:[c], as:[rank]});
    const legal = hand.map((c, i) => single(c, [2,2,14,16][i]));
    const view = {hand, seat:0, counts:[4,3,4,3], level:2, owner:null, target:null,
      history: [{seat:1,move:single(1,3)},{seat:2,move:null}], legal};
    const report = await model.request('policy', view);
    assert.equal(report.reason, 'model');
    assert(Number.isFinite(report.value) && report.choices.length > 1);
    assert.deepEqual((await model.request('choose', view)).move, report.move);
    assert(hand.includes(report.move.cards[0]));
    console.log('DanKS inference and review passed');
  } finally {
    model.stop();
  }
})().catch(e => {console.error(e.message); process.exitCode=1;});
"""

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path, help="Trusted locally built Mac release ZIP")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="guandan-verify-") as folder:
        home = Path(folder).resolve()
        release = home / "release"
        subprocess.run(["ditto", "-x", "-k", args.archive, release], check=True)
        app, = release.glob("*.app")
        subprocess.run(["codesign", "--verify", "--strict", "--deep", app], check=True)
        contents = app / "Contents"
        env = {
            "HOME": str(home), "LANG": "en_US.UTF-8", "TMPDIR": str(home),
            "PATH": "/usr/bin:/bin", "GD_CORE": str(contents / "Resources/Core/GuandanCore"),
        }
        subprocess.run([contents / "MacOS/node", "-e", CHECK], env=env,
                       cwd=contents / "Resources", timeout=90, check=True)
