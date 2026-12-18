import { accounts } from '../server/accounts.mjs'

const url=process.env.DATABASE_URL || process.env.DATABASE_URL_UNPOOLED
if(!url) throw new Error('Missing account database')
export default accounts({url}).handle
