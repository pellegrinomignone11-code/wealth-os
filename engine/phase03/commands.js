// Phase 03 planner: the accounts planner plus the commands of C1, C2, D65, D71 and D72. Every legacy command is planned
// exactly as planAccounts plans it; a Phase 03 rule changes a result only through a new command, a new field or a new
// claim, and then the change declares the capability it needs (D66: declared = deduced).
import { planAccounts } from '../accounts/commands.js'

export async function planPhase03(meta, command, clock, reader, live = false) {
  const change = await planAccounts(meta, command, clock, reader, live)
  return { ...change, capabilities: [] }
}
