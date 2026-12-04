// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';

const made = vi.hoisted(() => ({ options: [] as Record<string, unknown>[] }));
vi.mock('server-only', () => ({}));
vi.mock('@anthropic-ai/sdk', () => ({
  default: class {
    constructor(options: Record<string, unknown>) {
      made.options.push(options);
    }
  },
}));

import { createAnthropicClient } from './anthropic-client';

describe('createAnthropicClient', () => {
  it('names the workspace on every request when one is set, and sends no workspace header otherwise', () => {
    createAnthropicClient('key-1', 'wrkspc_01ABC');
    createAnthropicClient('key-2');
    expect(made.options[0]).toEqual({ apiKey: 'key-1', maxRetries: 0, defaultHeaders: { 'anthropic-workspace-id': 'wrkspc_01ABC' } });
    expect(made.options[1]).toEqual({ apiKey: 'key-2', maxRetries: 0 });
  });
});
