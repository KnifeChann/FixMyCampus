const fs = require('node:fs');
const path = require('node:path');
const {createClient} = require('@libsql/client');
const url = process.env.TURSO_DATABASE_URL;
if (!url || (!url.startsWith('file:') && !process.env.TURSO_AUTH_TOKEN)) {
  throw new Error('Set TURSO_DATABASE_URL and TURSO_AUTH_TOKEN.');
}
if (process.env.VERCEL && url.startsWith('file:')) throw new Error('A hosted Turso URL is required.');
const client = createClient({url, authToken: process.env.TURSO_AUTH_TOKEN});
let ready;
function initialize() {
  if (!ready) {
    const schema = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
    ready = client.executeMultiple(schema).catch(error => { ready = undefined; throw error; });
  }
  return ready;
}
function queries(connection) {
  const execute = (sql, args) => connection.execute({sql, args});
  async function all(sql, ...args) { return (await execute(sql, args)).rows; }
  async function one(sql, ...args) { return (await all(sql, ...args))[0]; }
  async function run(sql, ...args) {
    const result = await execute(sql, args);
    return {changes: result.rowsAffected, lastInsertRowid: result.lastInsertRowid};
  }
  return {all, one, run};
}
async function transaction(work) {
  const tx = await client.transaction('write');
  try {
    const value = await work(queries(tx));
    await tx.commit();
    return value;
  } catch (error) {
    if (!tx.closed) await tx.rollback();
    throw error;
  } finally { tx.close(); }
}
module.exports = {client, initialize, transaction, ...queries(client)};
