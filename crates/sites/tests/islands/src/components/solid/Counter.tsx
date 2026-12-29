import { createSignal, For, Show, type JSX } from 'solid-js';

const days = [{ day: 'Monday', at: '9 am' }, { day: 'Friday', at: '10 am' }];

export default function Counter(props: { title: string; children?: JSX.Element }) {
  const [count, setCount] = createSignal(0);
  return (
    <section class="solid">
      <h2 style={{ color: 'teal', 'font-size': '20px' }}>{props.title}</h2>
      <For each={days}>{(d) => <p>{d.day} <span>{d.at}</span></p>}</For>
      <Show when={count() === 0}><b>Not counted yet</b></Show>
      <button onClick={() => setCount(count() + 1)}>Solid counts {count()}</button>
      {props.children}
    </section>
  );
}
