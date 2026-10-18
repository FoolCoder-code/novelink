import type { Component } from 'vue'
import type { SlotKind } from '@/api/world'
import DateField from './fields/DateField.vue'
import DateRangeField from './fields/DateRangeField.vue'
import ImageField from './fields/ImageField.vue'
import ListField from './fields/ListField.vue'
import LongTextField from './fields/LongTextField.vue'
import MultiSelectField from './fields/MultiSelectField.vue'
import NumberField from './fields/NumberField.vue'
import RelationField from './fields/RelationField.vue'
import SelectField from './fields/SelectField.vue'
import TableField from './fields/TableField.vue'
import TagsField from './fields/TagsField.vue'
import TextField from './fields/TextField.vue'

export const FIELD_COMPONENTS: Record<SlotKind, Component> = {
  TEXT: TextField,
  LONG_TEXT: LongTextField,
  NUMBER: NumberField,
  DATE: DateField,
  DATE_RANGE: DateRangeField,
  SELECT: SelectField,
  MULTI_SELECT: MultiSelectField,
  TAGS: TagsField,
  RELATION: RelationField,
  LIST: ListField,
  TABLE: TableField,
  IMAGE: ImageField,
}
