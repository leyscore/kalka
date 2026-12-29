import { useState, type ReactNode } from 'react';
import { motto } from '../../data/team';
import { Badge } from './Badge';
import styles from './Hero.module.css';

interface Props {
	title: string;
	intro?: string;
	icon?: ReactNode;
	children?: ReactNode;
}

const points = [
	{ title: 'Quick', text: 'It starts at once' },
	{ title: 'Calm', text: 'It never shouts' },
];

export default function Hero({ title, intro = 'No intro yet', icon, children }: Props) {
	const [count, setCount] = useState(0);
	return (
		<section className={styles.hero}>
			<h2 className={styles.title}>{title}</h2>
			<p>{intro}</p>
			<p className={`${styles.note} wide`}>{motto}, said React</p>
			<Badge>New in React</Badge>
			<ul>
				{points.map((p) => (
					<li key={p.title}>
						<strong>{p.title}</strong> <span>{p.text}</span>
					</li>
				))}
			</ul>
			{icon}
			<button type="button" style={{ color: 'teal' }} onClick={() => setCount(count + 1)}>
				Count is {count}
			</button>
			<a href="/react">A link of React</a>
			<div className="inside">{children}</div>
		</section>
	);
}
