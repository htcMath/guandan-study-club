"""Fixed-deal paired test. Run python3 -B tests/benchmark.py from Guandan/."""
import argparse
import json
from pathlib import Path
import statistics
import subprocess
import sys
import time

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from model.adapter import choose, load_model


def benchmark(pairs: int, seed: int, cycle_levels=False, opponent="standard") -> None:
    load_model()
    start = time.perf_counter()
    results = []
    timings = []
    with subprocess.Popen(
        ["node", str(ROOT / "tests" / "duel.js"), str(pairs), str(seed),
         "cycle" if cycle_levels else "fixed", opponent],
        stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True,
    ) as proc:
        for line in proc.stdout:
            data = json.loads(line)
            if "scores" in data:
                results.append(data["scores"])
                if len(results) % 10 == 0 or len(results) == pairs:
                    scores = [s for pair in results for s in pair]
                    print(f"{len(results)} pairs, {sum(s > 0 for s in scores)}/{len(scores)} wins, "
                          f"net levels {sum(scores):+}, elapsed {time.perf_counter()-start:.1f}s",
                          flush=True)
                continue
            t = time.perf_counter()
            answer = choose(data)
            timings.append(time.perf_counter()-t)
            print(json.dumps(answer), file=proc.stdin, flush=True)
        assert proc.wait() == 0 and len(results) == pairs
    outcomes = [sum(s > 0 for s in pair) for pair in results]
    print("Both wins / split / both losses:", *(outcomes.count(n) for n in (2, 1, 0)))
    print("Per deal mean level difference:", round(statistics.mean(map(sum, results))/2, 3))
    print("Decisions, average, max seconds:", len(timings),
          round(statistics.mean(timings), 4), round(max(timings), 4))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--pairs", type=int, default=60)
    parser.add_argument("--seed", type=int, default=20261222)
    parser.add_argument("--cycle-levels", action="store_true")
    parser.add_argument("--opponent", choices=["standard", "advanced"], default="standard")
    args = parser.parse_args()
    if args.pairs < 1 or not 1 <= args.seed < 2147483647:
        parser.error("select at least one pair and a seed between 1 and 2147483646")
    benchmark(args.pairs, args.seed, args.cycle_levels, args.opponent)
