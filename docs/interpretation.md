# How to interpret results

## For engineering
- Look at **p75/p95** for tail latency, not only median.
- Check **confidence notes**: if bootstrap CI crosses zero, treat as directional/inconclusive.
- Inspect scenario notes for selector mismatches or failed iterations.
- Use insights as investigation leads, not root-cause proof.

## For management
- Use the Executive Summary for high-level impact.
- Focus on concrete metrics (e.g. "time to first visible message") with before/after values.
- "Mixed results" means some areas improved and others regressed.
- "Insufficient evidence" means the benchmark could not support a confident claim.

## Common pitfalls
- Faster but fewer messages rendered can indicate a functional regression.
- Lower request count can be good (caching/batching) or bad (missing data) depending on correctness.
- A single run on a noisy machine/network is not definitive.
