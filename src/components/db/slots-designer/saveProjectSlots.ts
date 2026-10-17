import { createProjectSlot, deleteProjectSlot, reorderProjectSlots, updateProjectSlot } from '@/api/world'
import type { ProjectSlotPlan } from './useSlotsDraft'

/**
 * Runs the plan as creates, updates, deletes, then one reorder.
 * Not atomic: a failed call leaves the earlier calls saved.
 */
export async function saveProjectSlots(groupTypeId: string, plan: ProjectSlotPlan): Promise<void> {
  const idByKey = new Map<string, string>()
  for (const create of plan.creates) {
    const slot = await createProjectSlot(groupTypeId, create.name, create.kind, create.required, create.showInList, create.optionsJson)
    idByKey.set(create.key, slot.id)
  }
  for (const update of plan.updates) {
    await updateProjectSlot(update.id, update.name, update.required, update.showInList, update.optionsJson)
  }
  for (const id of plan.deletes) {
    await deleteProjectSlot(id)
  }
  const finalIds = plan.order.map((key) => idByKey.get(key) ?? key)
  const expectedIds = [
    ...plan.savedOrder.filter((id) => !plan.deletes.includes(id)),
    ...plan.creates.map((create) => idByKey.get(create.key) ?? create.key),
  ]
  const sameOrder = finalIds.length === expectedIds.length && finalIds.every((id, index) => id === expectedIds[index])
  if (!sameOrder) await reorderProjectSlots(groupTypeId, finalIds)
}
