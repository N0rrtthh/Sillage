import { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { PasswordInput } from '../../src/ui/components/Fields';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function Form() {
  const [v, setV] = useState('');
  return (
    <>
      <label htmlFor="pw">Password</label>
      <PasswordInput id="pw" autoComplete="current-password" value={v} onChange={setV} />
    </>
  );
}

let host: HTMLDivElement;
afterEach(() => host.remove());

describe('password with show/hide', () => {
  it('starts hidden, shows and hides on tap, and keeps what was typed', async () => {
    host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    await act(async () => root.render(<Form />));
    const input = host.querySelector('input')!;
    const toggle = host.querySelector('button')!;
    expect(input).toHaveAttribute('type', 'password');
    expect(toggle).toHaveAccessibleName('Show password');
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    expect(toggle).toHaveAttribute('type', 'button'); // never submits the form

    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    await act(async () => {
      setValue.call(input, 'hunter22');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => toggle.click());
    expect(input).toHaveAttribute('type', 'text');
    expect(input).toHaveValue('hunter22');
    expect(toggle).toHaveAccessibleName('Hide password');
    expect(toggle).toHaveAttribute('aria-pressed', 'true');

    await act(async () => toggle.click());
    expect(input).toHaveAttribute('type', 'password');
    expect(input).toHaveValue('hunter22');
    await act(async () => root.unmount());
  });
});
