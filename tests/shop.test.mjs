import test from 'node:test'
import assert from 'node:assert/strict'
import {prepareTerrain,walkable} from '../server/terrain.mjs'
import {crossesWall} from '../server/doors.mjs'
import {cabins,generateTrees,height,floorHeight,shore} from '../src/world.js'
import {shop,shopWall,nearShop} from '../src/shop-site.js'
import {products,categories} from '../src/shop-catalog.js'

const s=Math.sin(shop.yaw),c=Math.cos(shop.yaw)
const at=(u,v)=>[shop.x+c*u+s*v,shop.z-s*u+c*v]
prepareTerrain()

test('the shop has a clear approach from the ridge and a solid footprint',()=>{
  assert.ok(shore(shop.x,shop.z)>20)
  for(const [x,z] of cabins)assert.ok(Math.hypot(x-shop.x,z-shop.z)>11)
  assert.ok(generateTrees().every(t=>Math.hypot(t.x-shop.x,t.z-shop.z)>9))
  let y=height(0,0)
  for(let v=Math.hypot(shop.x,shop.z);v>=2.14;v-=.09){
    const pos=at(0,v)
    assert.ok(walkable(...pos))
    const next=floorHeight(...pos)
    assert.ok(Math.abs(y-next)<.24)
    y=next
  }
  for(const [u,v] of [[0,2.14],[0,3.8],[-1,3.2]])assert.ok(nearShop(...at(u,v)))
  for(const [u,v] of [[0,-2.4],[0,5.4],[2.9,2.4]])assert.ok(!nearShop(...at(u,v)))
  for(const [u,v] of [[0,0],[0,2],[2,2.2],[-2,2.2],[0,-1.9]]){
    assert.ok(shopWall(...at(u,v)))
    assert.ok(!walkable(...at(u,v)))
  }
  const [x,z]=at(0,2.5)
  assert.ok(crossesWall({x,z},...at(0,-2.5),[]))
})

test('the store has four categories and no initial products',()=>{
  assert.deepEqual(Object.keys(categories),['accessories','skins','decorations','consumables'])
  assert.deepEqual(products,[])
})
