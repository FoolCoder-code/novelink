import { defineStore } from 'pinia'
import { ref } from 'vue'
import { clearBackground, getBackground, setBackground } from '@/api/background'
import { useToastStore } from '@/stores/toast'

/** The user's own background picture, as a URL that the page can show. Null while there is none. */
export const useBackgroundImageStore = defineStore('backgroundImage', () => {
  const url = ref<string | null>(null)

  function show(picture: Blob | null) {
    if (url.value) URL.revokeObjectURL(url.value)
    url.value = picture && URL.createObjectURL(picture)
  }

  async function run(action: () => Promise<void>) {
    try {
      await action()
      show(await getBackground())
    } catch (error) {
      useToastStore().pushError(error)
    }
  }

  return {
    url,
    load: () => run(async () => {}),
    choose: (path: string) => run(() => setBackground(path)),
    remove: () => run(clearBackground),
  }
})
