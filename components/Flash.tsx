export default function Flash({ error, ok }: { error?: string; ok?: string }) {
  return (
    <>
      {error && <div className="msg error">{error}</div>}
      {ok && <div className="msg ok">{ok}</div>}
    </>
  );
}
