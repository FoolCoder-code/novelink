import { defineStore } from 'pinia'
import { ref } from 'vue'
import { readStored, writeStored } from '@/stores/registryValue'

export const DATE_FORMATS = ['yyyy/MM/dd', 'yyyy-MM-dd', 'MM/dd/yyyy', 'dd/MM/yyyy'] as const

export type DateFormat = (typeof DATE_FORMATS)[number]

const KEY = 'dateFormat'
const DEFAULT_FORMAT: DateFormat = 'yyyy/MM/dd'

function isDateFormat(value: unknown): value is DateFormat {
  return (DATE_FORMATS as readonly unknown[]).includes(value)
}

/** Display format for calendar dates: snapshot and backup times, and projects last opened two weeks ago or more. */
export const useDateFormatStore = defineStore('dateFormat', () => {
  const format = ref<DateFormat>(DEFAULT_FORMAT)

  async function load() {
    format.value = await readStored(KEY, isDateFormat, DEFAULT_FORMAT)
  }

  function setFormat(value: DateFormat) {
    return writeStored(format, KEY, value)
  }

  return { format, load, setFormat }
})
