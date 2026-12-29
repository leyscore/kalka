import './badge.css';

export function Badge({ children, className = '' }: { children: React.ReactNode; className?: string }) {
	return <span className={`badge ${className}`}>{children}</span>;
}
export const Plain = () => <p>Nothing around me</p>;
