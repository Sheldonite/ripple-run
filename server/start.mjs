import { makeServer } from './http.mjs'

const server = makeServer()
server.listen(Number(process.env.PORT || 10000), '0.0.0.0', () => {
  console.log('Ripple Run is listening on port', server.address().port)
})

process.once('SIGTERM', () => {
  server.closeRooms()
  server.close(() => process.exit(0))
  setTimeout(() => process.exit(0), 5000).unref()
})
