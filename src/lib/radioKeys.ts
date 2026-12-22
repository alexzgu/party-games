/** A row of sibling radio buttons. Use the same selection path as a pointer or Space. */
export function radioKeys(event: KeyboardEvent & { currentTarget: HTMLButtonElement }) {
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  const button = event.currentTarget;
  const radios = button.parentElement?.querySelectorAll<HTMLButtonElement>(':scope > button[role="radio"]:enabled');
  if (!radios?.length) return;
  const index = Array.from(radios).indexOf(button);
  let target: HTMLButtonElement;
  switch (event.key) {
    case 'ArrowRight':
    case 'ArrowDown': target = radios[(index + 1) % radios.length]; break;
    case 'ArrowLeft':
    case 'ArrowUp': target = radios[(index + radios.length - 1) % radios.length]; break;
    case 'Home': target = radios[0]; break;
    case 'End': target = radios[radios.length - 1]; break;
    default: return;
  }
  event.preventDefault();
  target.focus();
  target.click();
}
