/** A robot's mind: a brain cut from straight edges, with traces instead of folds. */
export default function MindIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinejoin="miter"
      strokeLinecap="square"
      aria-hidden="true"
      className={className}
    >
      {[undefined, "matrix(-1 0 0 1 24 0)"].map((mirror) => (
        <g key={mirror ?? "left"} transform={mirror}>
          <path d="M10.6 3.2H7.4L4.6 6v3L2.4 11.2v3.4l2.2 2.2v1.6l2.8 2.4h3.2z" />
          <path d="M10.6 8.4H8.9L7.6 9.7M10.6 15.6H8.6L7 14" />
          <path d="M6.7 9.9h1.2v1.2H6.7zM5.9 12.7h1.2v1.2H5.9z" fill="currentColor" stroke="none" />
        </g>
      ))}
    </svg>
  );
}
