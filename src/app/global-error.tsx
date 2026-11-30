'use client';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="th" style={{ colorScheme: 'dark' }}>
      <body
        style={{
          margin: 0,
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: '#08090D',
          color: '#F1F5F9',
          fontFamily: 'system-ui, sans-serif',
          padding: '24px',
        }}
      >
        <div style={{ maxWidth: 380, textAlign: 'center' }}>
          <h1 style={{ fontSize: 16, fontWeight: 700, marginBottom: 8 }}>
            ระบบขัดข้อง
          </h1>
          <p style={{ fontSize: 13, color: '#a1a1aa', lineHeight: 1.6 }}>
            เกิดข้อผิดพลาดร้ายแรง กรุณาโหลดหน้าใหม่
          </p>
          {error.digest && (
            <p style={{ fontSize: 11, color: '#71717a', marginTop: 8 }}>
              รหัสอ้างอิง: {error.digest}
            </p>
          )}
          <button
            type="button"
            onClick={reset}
            style={{
              marginTop: 16,
              padding: '8px 16px',
              borderRadius: 999,
              border: 'none',
              background: '#F1F5F9',
              color: '#090B10',
              fontSize: 12,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            โหลดหน้าใหม่
          </button>
        </div>
      </body>
    </html>
  );
}
