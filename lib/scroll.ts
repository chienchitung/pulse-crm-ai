/** Scrolls the list around an element until it is in the middle. Unlike scrollIntoView, it never moves the page itself, which on phones would push the header away. */
export const scrollToMiddle = (el: HTMLElement) => {
  for (let box = el.parentElement; box; box = box.parentElement) {
    if (box.scrollHeight <= box.clientHeight || !/auto|scroll/.test(getComputedStyle(box).overflowY)) continue;
    const row = el.getBoundingClientRect(), frame = box.getBoundingClientRect();
    box.scrollTop += row.top + row.height / 2 - (frame.top + frame.height / 2);
    return;
  }
};
