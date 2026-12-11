# Phase 01 · Performance Benchmark Report

Chromium headless **156.0.8078.79**, Node **v24.22.3**, Linux x64, AMD EPYC 9V74 80-Core Processor. Scheduler reports 3 logical CPUs; cgroup CPU quota 200000 100000, memory limit 8589934592 bytes. Native IndexedDB on loopback; fresh origin partition per run, synthetic records only. 3 independent runs per size, 10 warm reads and 10 commits per run. Nearest-rank percentiles. With three observations, p95 is the maximum observed and has low statistical confidence. No iPhone, WebKit or public network SLA is implied.

Reproduce with:

```sh
PLAYWRIGHT_BROWSERS_PATH=/workspace/.wealth-os-playwright node engine/qa/benchmark.mjs
```

Timings are milliseconds, **p50 / p95 (n)**. Offline render measures reloading the already installed QA shell and waiting for its ready signal. Warm read measures the engine query, not paint/navigation of a future production Dashboard. Replay reads and verifies the stored journal, postings, balances, audit and claims against a rebuilt snapshot. Restore preview and stage each parse and replay the candidate; activation is measured separately. Storage is an estimate delta at the origin after initial restore and excludes the initial cache baseline; it is not raw database file size. Backup bytes are exact transfer size before the ten measured commits.

| Misura | 500 eventi | 5.000 eventi | 50.000 eventi |
|---|---:|---:|---:|
| Apertura motore e lettura contesto | 4.5 / 7.4 (3) | 2.9 / 3.7 (3) | 2.7 / 3.4 (3) |
| Query warm | 1.1 / 1.5 (30) | 0.9 / 1.4 (30) | 1 / 2.1 (30) |
| Commit singolo | 2.6 / 4.8 (30) | 2.1 / 7.5 (30) | 2.2 / 7.7 (30) |
| Query storica | 7.9 / 8.2 (3) | 74.2 / 75.6 (3) | 562.5 / 654.6 (3) |
| Replay più verifica | 71.9 / 79.6 (3) | 519.1 / 577.1 (3) | 5346.1 / 5543.8 (3) |
| Backup verificato | 64.5 / 66.9 (3) | 530.8 / 563.5 (3) | 5664.6 / 6102.9 (3) |
| Anteprima restore | 63.9 / 67.3 (3) | 217.5 / 242 (3) | 1695.5 / 1896 (3) |
| Stage restore | 138.1 / 191.6 (3) | 1174 / 1250.2 (3) | 11835.4 / 12343 (3) |
| Attivazione | 2.1 / 2.4 (3) | 2.1 / 2.2 (3) | 5.1 / 9.1 (3) |
| Rendering shell offline | 63.09 / 66.27 (3) | 69.89 / 75.17 (3) | 74.11 / 78.57 (3) |

| Dataset | Posting | Conti | Mesi coperti | Backup byte p50/p95 | Stima storage byte p50/p95 |
|---|---:|---:|---:|---:|---:|
| 500 | 1499 | 20 | 120 | 167155 / 167155 (3) | 1355776 / 1355776 (3) |
| 5000 | 14999 | 20 | 120 | 1635276 / 1635276 (3) | 12730368 / 12730368 (3) |
| 50000 | 149999 | 20 | 120 | 16406453 / 16406453 (3) | 127307776 / 127307776 (3) |

Commit e shell offline hanno rispettato gli obiettivi iniziali nel contesto desktop misurato. La query warm del motore è sotto un secondo, mentre la futura schermata completa resta da misurare. Il tempo di stage del restore è cresciuto con il volume e resta una priorità di collaudo con quota/dispositivo reali. Il target di importare 1.000 righe CSV in cinque secondi è non misurato: il CSV operativo è escluso da Phase 01.
