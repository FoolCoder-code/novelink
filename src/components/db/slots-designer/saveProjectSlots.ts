import {
  createProjectSlot,
  deleteProjectSlot,
  reorderProjectSlots,
  setProjectSlotOverride,
  updateProjectSlot,
} from '@/api/world'
import type { ProjectSlotPlan } from './useSlotsDraft'

/**
 * Runs the plan as deletes, overrides, updates, creates, then one reorder, so a freed name is reusable.
 * Not atomic: a failed call leaves the earlier calls saved.
 */
export async function saveProjectSlots(groupTypeId: string, plan: ProjectSlotPlan): Promise<void> {
  for (const id of plan.deletes) {
    await deleteProjectSlot(id)
  }
  for (const override of plan.overrides) {
    await setProjectSlotOverride(override.groupSlotId, override.name, override.required, override.showInList, override.optionsJson)
  }
  for (const update of plan.updates) {
    await updateProjectSlot(update.id, update.name, update.required, update.showInList, update.optionsJson)
  }
  const idByKey = new Map<string, string>()
  for (const create of plan.creates) {
    const slot = await createProjectSlot(groupTypeId, create.name, create.kind, create.required, create.showInList, create.optionsJson)
    idByKey.set(create.key, slot.id)
  }
  const finalIds = plan.order.map((key) => idByKey.get(key) ?? key)
  const expectedIds = [
    ...plan.savedOrder.filter((id) => !plan.deletes.includes(id)),
    ...plan.creates.map((create) => idByKey.get(create.key) ?? create.key),
  ]
  const sameOrder = finalIds.length === expectedIds.length && finalIds.every((id, index) => id === expectedIds[index])
  if (!sameOrder) await reorderProjectSlots(groupTypeId, finalIds)
}
