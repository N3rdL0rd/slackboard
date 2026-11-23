import type { SyncResponse, SyncTransport } from "../core/kilterApi";

/**
 * The sync stream over XMLHttpRequest. React Native hands a response's text to `onprogress` as it arrives, so the stream can be read
 * while the service keeps the connection open (it does, after the last checkpoint). Expo's streaming `fetch` never returned for a
 * small response from this service, which stalled every sync after the first.
 */
export function xhrTransport(outer?: AbortSignal): SyncTransport {
  return (url, init) =>
    new Promise<SyncResponse>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      const pieces: string[] = [];
      const waiting: { resolve: (r: IteratorResult<string>) => void; reject: (e: Error) => void }[] = [];
      let ended = false;
      let failure: Error | null = null;
      let seen = 0;
      let opened = false;

      const wake = () => {
        for (const w of waiting.splice(0)) {
          if (failure) w.reject(failure);
          else if (pieces.length) w.resolve({ value: pieces.shift()!, done: false });
          else if (ended) w.resolve({ value: undefined, done: true });
          else waiting.push(w);
        }
      };
      const take = () => {
        const text = xhr.responseText ?? "";
        if (text.length > seen) {
          pieces.push(text.slice(seen));
          seen = text.length;
        }
      };
      const fail = (message: string) => {
        failure = new Error(message);
        if (!opened) reject(failure);
        wake();
      };

      const chunks: AsyncIterable<string> = {
        [Symbol.asyncIterator]: () => ({
          next: () =>
            new Promise<IteratorResult<string>>((res, rej) => {
              waiting.push({ resolve: res, reject: rej });
              wake();
            }),
        }),
      };

      xhr.open("POST", url);
      for (const [k, v] of Object.entries(init.headers)) xhr.setRequestHeader(k, v);
      xhr.responseType = "text";
      xhr.onprogress = () => { take(); wake(); };
      xhr.onreadystatechange = () => {
        if (xhr.readyState === 2 && !opened) {
          opened = true;
          resolve({ status: xhr.status, chunks, close: () => xhr.abort() });
        } else if (xhr.readyState === 4) {
          take();
          ended = true;
          if (!opened) {
            opened = true;
            resolve({ status: xhr.status, chunks, close: () => xhr.abort() });
          }
          wake();
        }
      };
      xhr.onerror = () => fail("the connection failed");
      xhr.ontimeout = () => fail("the connection timed out");
      const stop = () => {
        xhr.abort();
        ended = true;
        if (!opened) {
          opened = true;
          reject(new Error("the request was cancelled"));
        }
        wake();
      };
      outer?.addEventListener("abort", stop);
      init.signal?.addEventListener("abort", stop);
      xhr.send(init.body);
    });
}
