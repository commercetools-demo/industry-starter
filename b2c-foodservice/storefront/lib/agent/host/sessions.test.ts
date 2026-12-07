import { describe, expect, it } from 'vitest';
import { MemorySessionStore } from '../store/memory-store';
import { adoptSessionForCustomer, cleanMessage, contextFor, isAgentSessionId, resolveSession, startSession } from './sessions';

const principal = { userId: 'anon-1', anonymousId: 'anon-1', country: 'US', locale: 'en-US', currency: 'USD' };

describe('assistant sessions', () => {
  it('creates an unguessable id and resolves it for the same principal only', async () => {
    const store = new MemorySessionStore({});
    const s = await startSession(store, principal);
    expect(isAgentSessionId(s.id)).toBe(true);
    expect(await resolveSession(store, s.id, principal)).not.toBeNull();
    expect(await resolveSession(store, s.id, { ...principal, userId: 'cust-9' })).toBeNull();
    // a mismatch ends the session
    expect(await resolveSession(store, s.id, principal)).toBeNull();
  });

  it('ends a session when the market changed', async () => {
    const store = new MemorySessionStore({});
    const s = await startSession(store, principal);
    expect(await resolveSession(store, s.id, { ...principal, country: 'CA', locale: 'en-CA', currency: 'CAD' })).toBeNull();
    expect(await store.get(s.id)).toBeNull();
  });

  it('refuses malformed ids without touching the store', async () => {
    const store = new MemorySessionStore({});
    expect(await resolveSession(store, 'nope', principal)).toBeNull();
    expect(await resolveSession(store, undefined, principal)).toBeNull();
  });

  it('builds the context from the principal and omits absent fields', async () => {
    const store = new MemorySessionStore({});
    const ctx = contextFor(await startSession(store, principal));
    expect(ctx.customerId).toBeUndefined();
    expect(ctx.currency).toBe('USD');
    expect(ctx.page.pageType).toBe('other');
  });

  it('cleans the message', () => {
    expect(cleanMessage('  hi ')).toBe('hi');
    expect(cleanMessage('   ')).toBeNull();
    expect(cleanMessage('x'.repeat(2001))).toBeNull();
    expect(cleanMessage(5)).toBeNull();
  });
});

describe('adoptSessionForCustomer (sign-in keeps the conversation)', () => {
  const anon = { userId: 'anon-1', anonymousId: 'anon-1', country: 'US', locale: 'en-US', currency: 'USD', timezone: 'America/New_York' };

  it('moves the anonymous session to the customer with its transcript; the customer then resolves it', async () => {
    const store = new MemorySessionStore();
    const started = await startSession(store, anon);
    const before = await store.get(started.id);
    await store.save({ ...before!.session, messages: [{ role: 'user', content: 'Which pods are decaf?' }] as never }, before!.version);
    expect(await adoptSessionForCustomer(store, started.id, 'anon-1', 'cust-9')).toBe(true);
    const loaded = await resolveSession(store, started.id, { userId: 'cust-9', country: 'US', locale: 'en-US' });
    expect(loaded?.session.principal).toEqual({ userId: 'cust-9', customerId: 'cust-9', country: 'US', locale: 'en-US', currency: 'USD', timezone: 'America/New_York' });
    expect(loaded?.session.messages).toHaveLength(1);
    // Signing in again as the same customer is a no-op.
    expect(await adoptSessionForCustomer(store, started.id, 'anon-1', 'cust-9')).toBe(true);
  });

  it('never moves another anonymous shopper\'s session, or a session that already belongs to a customer', async () => {
    const store = new MemorySessionStore();
    const other = await startSession(store, anon);
    expect(await adoptSessionForCustomer(store, other.id, 'anon-2', 'cust-9')).toBe(false);
    const customers = await startSession(store, { userId: 'cust-1', customerId: 'cust-1', country: 'US', locale: 'en-US' });
    expect(await adoptSessionForCustomer(store, customers.id, 'anon-1', 'cust-9')).toBe(false);
    expect((await store.get(other.id))?.session.principal.userId).toBe('anon-1');
    expect((await store.get(customers.id))?.session.principal.userId).toBe('cust-1');
  });

  it('no session id, a malformed one, no anonymous id or an unknown session: nothing to move', async () => {
    const store = new MemorySessionStore();
    const s = await startSession(store, anon);
    expect(await adoptSessionForCustomer(store, undefined, 'anon-1', 'cust-9')).toBe(false);
    expect(await adoptSessionForCustomer(store, 'short', 'anon-1', 'cust-9')).toBe(false);
    expect(await adoptSessionForCustomer(store, s.id, undefined, 'cust-9')).toBe(false);
    expect(await adoptSessionForCustomer(store, 'A'.repeat(43), 'anon-1', 'cust-9')).toBe(false);
  });
});
