import { describe, expect, it, vi } from 'vitest';
import { ObjectUrlManager } from '../../src/utils/object-url-manager';

describe('ObjectUrlManager', () => {
  it('revokes individual and all URLs', () => {
    const create = vi
      .spyOn(URL, 'createObjectURL')
      .mockReturnValueOnce('blob:one')
      .mockReturnValueOnce('blob:two');
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const manager = new ObjectUrlManager();
    const one = manager.create(new Blob());
    manager.create(new Blob());
    manager.revoke(one);
    manager.clear();
    expect(create).toHaveBeenCalledTimes(2);
    expect(revoke).toHaveBeenCalledWith('blob:one');
    expect(revoke).toHaveBeenCalledWith('blob:two');
    expect(manager.size).toBe(0);
  });
});
