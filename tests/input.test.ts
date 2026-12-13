import { describe, expect, it } from 'vitest';
import { Input } from '@/core/Input';
import { DEFAULT_BINDINGS } from '@/core/actions';

describe('held gamepad buttons', () => {
  it('count as holding the game action they are mapped to', () => {
    const input = new Input(window, DEFAULT_BINDINGS);
    expect(input.isDown('handbrake')).toBe(false);
    // Button 1 (B) is the handbrake, button 2 (X) the horn.
    (input as unknown as { down: Set<string> }).down.add('Pad1');
    expect(input.isDown('handbrake')).toBe(true);
    expect(input.isDown('horn')).toBe(false);
    (input as unknown as { down: Set<string> }).down.add('Pad2');
    expect(input.isDown('horn')).toBe(true);
    (input as unknown as { down: Set<string> }).down.delete('Pad1');
    expect(input.isDown('handbrake')).toBe(false);
  });

  it('gamepad presses count for one-shot actions like attack', () => {
    const input = new Input(window, DEFAULT_BINDINGS);
    expect(input.pressed('attack')).toBe(false);
    (input as unknown as { pressedFrame: Set<string> }).pressedFrame.add('Pad7');
    expect(input.pressed('attack')).toBe(true);
    expect(input.pressed('reload')).toBe(false);
  });
});
