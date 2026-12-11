import type { Page } from "./types.js";

/** Walks every page of a cursor list: `for await (const bot of paginate((cursor) => client.bots({ cursor })))`. */
export async function* paginate<T>(fetchPage: (cursor: string | undefined) => Promise<Page<T>>, opts: { maxPages?: number } = {}): AsyncGenerator<T, void, void> {
  const maxPages = opts.maxPages ?? Number.POSITIVE_INFINITY;
  let cursor: string | undefined;
  for (let n = 0; n < maxPages; n++) {
    const page = await fetchPage(cursor);
    for (const item of page.data) yield item;
    if (!page.next) return;
    cursor = page.next;
  }
}
