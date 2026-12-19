export const categories={
  accessories:'Accessories',
  skins:'Skins',
  decorations:'Decorations',
  consumables:'Consumables'
}

/**
 * @typedef {Object} Product
 * @property {string} id Stable key shared by the catalog and player inventory.
 * @property {keyof typeof categories} category
 * @property {string} name
 * @property {string} preview Local image path.
 * @property {string} [asset] Optional model or skin asset path.
 * @property {number} stackLimit
 * @property {{amount:number, currency:string}} [price] Display only. Any
 *   future purchase must resolve the product and its actual cost on the server.
 *
 * @typedef {{productId:string, quantity:number, equipped?:boolean}} InventoryEntry
 */

/** @type {readonly Product[]} */
export const products=[]
