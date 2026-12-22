import { describe, expect, it, vi } from 'vitest';
import { createSystemConfirm } from './confirm';

describe('createSystemConfirm', () => {
  it('passes the message to the window confirm and returns its answer', () => {
    const native = vi.fn<(message: string) => boolean>().mockReturnValueOnce(true).mockReturnValueOnce(false);
    const confirm = createSystemConfirm(() => ({ confirm: native }));

    expect(confirm.confirm('Удалить все задачи?')).toBe(true);
    expect(confirm.confirm('Удалить все задачи?')).toBe(false);
    expect(native).toHaveBeenCalledTimes(2);
    expect(native).toHaveBeenCalledWith('Удалить все задачи?');
  });
});
