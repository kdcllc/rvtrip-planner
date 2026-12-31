import { describe, expect, it, vi } from 'vitest'
import { recordAdminAudit } from './adminAudit'

const admin = { id: 'a', email: 'a@x.y', isAdmin: true }
const failing = () => ({ insertAudit: vi.fn().mockRejectedValue(new Error('boom')) })

describe('recordAdminAudit', () => {
  it('writes the row', async () => {
    const repo = { insertAudit: vi.fn() }
    await recordAdminAudit(repo, admin, 'disable_user', { userId: 'u' })
    expect(repo.insertAudit).toHaveBeenCalledWith({
      adminUserId: 'a',
      adminEmail: 'a@x.y',
      action: 'disable_user',
      targetUserId: 'u',
      tripId: null,
      detail: null,
    })
  })

  it('logs and continues for a read, throws for a mutation', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    await expect(recordAdminAudit(failing(), admin, 'list_users')).resolves.toBeUndefined()
    await expect(recordAdminAudit(failing(), admin, 'delete_user')).rejects.toThrow('boom')
    expect(log).toHaveBeenCalledTimes(2)
    log.mockRestore()
  })
})
