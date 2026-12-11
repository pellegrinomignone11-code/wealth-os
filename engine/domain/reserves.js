import { bounded, integer, MAX_INTERMEDIATE, requireThat } from './money.js'

// Projection primitive. Existing reserves may become uncovered after a real expense.
export function freeCash(cash, reserves, commitments, overlap) {
  const values = [cash, reserves, commitments, overlap].map(value => integer(value, MAX_INTERMEDIATE))
  const [available, reserved, due, shared] = values
  requireThat(reserved >= 0n && due >= 0n && shared >= 0n && shared <= reserved && shared <= due, 'INVALID_COVERAGE')
  return bounded(available - reserved - due + shared, MAX_INTERMEDIATE)
}

export function requireAllocationCapacity(cash, existing, requested) {
  const [available, allocated, proposal] = [cash, existing, requested].map(value => integer(value))
  requireThat(allocated >= 0n && proposal > 0n && proposal <= available - allocated, 'ALLOCATION_CAPACITY')
}
