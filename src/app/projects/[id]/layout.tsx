/** The shell lives in the root layout; project pages check the project themselves (loadProject). */
export default function ProjectLayout({ children }: LayoutProps<"/projects/[id]">) {
  return children;
}
