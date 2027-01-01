// Existing tests assert "primary secondary" labels, so each test file starts with English as the secondary.
localStorage.setItem('novelink.secondaryLanguage', 'en')

// jsdom has no matchMedia. Components read the reduced-motion query, so answer "no preference" when it is missing.
if (!window.matchMedia) {
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia
}

// jsdom has no elementsFromPoint. Open menus look for the boxes under them, so report none when it is missing.
if (!document.elementsFromPoint) document.elementsFromPoint = () => []
