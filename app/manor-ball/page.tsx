import Header from '@/components/Header'
import Footer from '@/components/Footer'
import ManorBallApp from '@/components/manor-ball/ManorBallApp'

export const metadata = {
  title: 'Manor Ball | The Manor Podcast',
  description: 'Manor Ball: Oxford United arcade football. Fast. Unpredictable. Slightly ridiculous.',
}

export default function ManorBallPage() {
  return (
    <>
      <Header />
      <main className="flex-1 bg-gray-950 min-h-screen">
        <ManorBallApp />
      </main>
      <Footer />
    </>
  )
}
