# Phase 01 · iPhone hardware QA checklist

> **Phase 07 (M7):** il protocollo corrente è `phase07/M7-GUIDA-COLLAUDO.md` con `phase07/M7-CHECKLIST.md`. Quanto segue è la lista storica della Phase 01.

Record model, iOS version, Safari build, origin, foreground/standalone mode, archive size, fixture identifier, evidence and exact result. Use a dedicated test origin and synthetic files only. No target minimum iOS version is approved yet.

- [ ] Safari HTTPS at project-style path `/wealth-os/`, install app to Home Screen; check scope, manifest and startup.
- [ ] IndexedDB actual commit, two Safari tabs with stale context, then explicit retry; verify stale tab cannot overwrite or duplicate.
- [ ] Compare Safari and standalone persistence and partition boundaries. Keep data separate if the device partitions them.
- [ ] Close/reopen, device reboot and airplane-mode cold reopen after app and worker ready. Fresh install without network must report unavailable.
- [ ] Upgrade with old client open and versionchange; confirm safe waiting, close connections and replay data after update.
- [ ] Synthetic V4 preflight, exact parity and old archive preservation; interrupted stage and post-activation source divergence.
- [ ] Export/restore with Files, low-storage/quota conditions, cancel or repeat restore, purge interrupted with stale tab, durability after reboot.
- [ ] Measure warm screen/query, commit, offline launch and restore across approved synthetic data sizes. Capture procedure, repetitions, p50/p95 and available space.
- [ ] Preserve V4.2 form and keyboard behavior, safe area and accessibility at the release gate; there is no Phase 01 production UI.

**Separate evidence already available.** The Product Owner attested V4.2 production update on iPhone, preservation of real data, checked functionality and offline use. The twelve physical-iPhone V4.2 staging QA tests are another Product Owner attestation, separate from production. Neither is a V5 hardware result. Phase 01 iPhone tests remain unevaluated.
