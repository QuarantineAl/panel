// What jsdom leaves out. Motion counts as reduced: there is no animate().
if (typeof window !== 'undefined') {
  window.matchMedia = ((query: string) => ({ matches: query.includes('reduce'), addEventListener() {}, removeEventListener() {} })) as never;
  window.ResizeObserver = class { observe() {} disconnect() {} unobserve() {} };
  window.CSS = { escape: (text: string) => text } as never;
}
