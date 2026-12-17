// The sound output the person picked, kept between runs. null means automatic: the
// controller's sound card when it is plugged in, otherwise the computer's default output.
const KEY = 'output'

export function savedOutput(store: Pick<Storage, 'getItem'> = localStorage): string | null {
  const name = store.getItem(KEY)
  return name === null || name === '' ? null : name
}

export function saveOutput(
  name: string | null,
  store: Pick<Storage, 'setItem' | 'removeItem'> = localStorage
): void {
  if (name === null) store.removeItem(KEY)
  else store.setItem(KEY, name)
}
