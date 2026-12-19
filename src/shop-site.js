// Clover & Pine faces the ridge. The land falls away toward the front steps.
export const shop={x:16,z:32,y:26.2,yaw:Math.atan2(-16,-32)}
const c=Math.cos(shop.yaw),s=Math.sin(shop.yaw)
export function shopLocal(x,z){
  const dx=x-shop.x,dz=z-shop.z
  return {side:dx*c-dz*s,front:dx*s+dz*c}
}
export function nearShop(x,z){
  const {side,front}=shopLocal(x,z)
  return front>=1.86 && front<=4.48 && Math.abs(side)<=1.42
}
export function shopWall(x,z,margin=.23){
  if(Math.abs(x-shop.x)>5 || Math.abs(z-shop.z)>5)return false
  const {side,front}=shopLocal(x,z)
  const u=Math.abs(side)
  return u<2.64+margin && front> -1.79-margin &&
    (front<1.9+margin || (u>.84-margin && front<2.115+margin))
}
export function shopStep(x,z){
  if(Math.abs(x-shop.x)>4 || Math.abs(z-shop.z)>4)return
  const {side,front}=shopLocal(x,z)
  if(Math.abs(side)<.98 && front>=1.67 && front<=2.71)
    return shop.y+(front<2.25 ? .004 : -.104)
}
