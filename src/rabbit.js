import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import { asset } from './world.js'

const { sin, cos, PI, exp } = Math
const { clamp, smoothstep, lerp, damp } = THREE.MathUtils

function addFace({ Head, Nose }) {
  const eyes = new THREE.InstancedMesh(
    new THREE.SphereGeometry(1, 16, 12),
    new THREE.MeshStandardMaterial({ color: 0x29181a, roughness: .18 }),
    2
  )
  const glints = new THREE.InstancedMesh(
    new THREE.SphereGeometry(.007, 8, 6),
    new THREE.MeshBasicMaterial({ color: 0xffffec }),
    2
  )
  const strands = []
  for (let i = 0; i < 2; i++) {
    const sign = i ? 1 : -1
    const y = i ? .301 : .286
    const m = new THREE.Matrix4().makeRotationY(sign * 1.08)
    m.scale(new THREE.Vector3(.04, .047, .029))
    eyes.setMatrixAt(i, m.setPosition(sign*.169, y, .325))
    glints.setMatrixAt(i, new THREE.Matrix4().makeTranslation(sign*.182, y+.016, .351))
    for (let k = 0; k < 6; k++) {
      const points = []
      for (let j = 0; j <= 4; j++) {
        const t = j/4
        points.push([sign*(.076 + (.228+.04*sin(k*7))*t),
          -.032+.006*k + (.028*k-.092)*t - t*t*.046,
          .004 + .03*t - (.038+.008*k)*t*t])
        if (j) strands.push(...points[j-1], ...points[j])
      }
    }
  }
  Head.add(eyes, glints)
  const whiskers = new THREE.BufferGeometry()
  whiskers.setAttribute('position', new THREE.Float32BufferAttribute(strands, 3))
  const lines = new THREE.LineSegments(whiskers, new THREE.LineBasicMaterial({
    color: 0xfff4df, transparent: true, opacity: .24, depthWrite: false,
  }))
  Nose.add(lines)
  return { eyes, glints, lines }
}

let template
export async function createRabbit() {
  const { scene } = await new GLTFLoader().loadAsync(asset('/models/rabbit.glb'))
  const coat = scene.getObjectByName('Coat')
  coat.castShadow = coat.receiveShadow = true
  coat.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1.8)
  coat.material.normalScale.multiplyScalar(.58)
  // Simulate backlit guard hairs at grazing angles on the coat.
  coat.material.onBeforeCompile = shader => {
    shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>', `
      vec3 worldNormal = inverseTransformDirection(normal,viewMatrix);
      float facing = 1.0 - max(dot(normal,normalize(vViewPosition)),0.0);
      float rim = pow(facing,2.3)*smoothstep(-.35,.84,dot(worldNormal,normalize(vec3(-.84,.33,-.54))));
      outgoingLight += vec3(.8,.56,.26)*rim + diffuseColor.rgb*vec3(.061,.082,.103);
      #include <opaque_fragment>
    `)
  }

  template = scene
  return createPeerRabbit()
}

// Share the coat geometry and textures. Each visitor has their own skeleton.
export function createPeerRabbit() {
  const scene = clone(template)
  const root = new THREE.Group()
  root.name = 'Rabbit'
  root.add(scene)
  const scale = .72 / 1.819
  scene.scale.setScalar(scale)
  scene.rotation.y = PI
  const coat = scene.getObjectByName('Coat')
  const bones = Object.fromEntries(coat.skeleton.bones.map(b => [b.name, b]))
  const { Chest, Head, Nose, Tail, Pelvis } = bones
  const { eyes, glints, lines } = addFace(bones)
  const legs = ['L', 'R'].map(s => ({
    sign: s === 'L' ? 1 : -1,
    ear: bones['Ear'+s], tip: bones['Tip'+s], arm: bones['Arm'+s],
    paw: bones['Paw'+s], thigh: bones['Thigh'+s], hock: bones['Hock'+s]
  }))

  let phase = 0, stride = 0, jumpPitch = 0, prevAir = 0
  function update(dt, time, speed = 0, air = 0) {
    const fast = clamp(speed/9, 0, 1)
    const jump = smoothstep(air, 0, .35)
    const moving = smoothstep(speed, .02, 1.65)
    stride = damp(stride, moving, moving > stride ? 14 : 19, dt)
    if (stride < .007) phase = 0
    else phase = (phase + dt*(1.72 + 1.91*fast)) % 1
    const velocity = (air-prevAir) / Math.max(dt, .001)
    prevAir = air
    jumpPitch = damp(jumpPitch, clamp(-velocity*.075, -.35, .37), 18, dt)

    // A bound has a short contact phase. The hind legs push off together,
    // extend behind the hips, then tuck back beneath the chest for landing.
    const t = clamp((phase-.066)/.84, 0, 1)
    const arc = 4*t*(1-t)
    const run = stride*(1-jump)
    const reach = run*arc + jump
    const flex = run*(1-arc)
    const lift = run*arc*lerp(.139,.288,fast)
    const pitch = -.202*sin(2*PI*t)*run + jumpPitch*jump
    const breathe = sin(time*4.8 + .28*sin(time*.7))
    const sniff = (.58+.42*sin(2.62*time))*(1-stride)
    const look = sin(.86*time)*Math.pow(.5+.5*sin(time*.68), 4)*(1-stride)*(1-jump)
    scene.position.y = scale*.906 + lift
    Pelvis.rotation.x = pitch
    Pelvis.scale.y = 1-.078*flex+.019*reach
    Pelvis.position.y = -.41-.015*flex
    Chest.position.z = .21+.087*reach-.019*flex
    Chest.scale.set(1+.012*breathe, 1+.013*breathe, 1)
    Chest.rotation.x = .047*flex - .71*pitch + .03*reach
    Head.rotation.set(-.053-.04*sniff+.033*breathe+.084*flex-.21*pitch, .56*look, -.13*look)
    Nose.position.y = .12 + sniff*.009*sin(26*time)
    Nose.scale.x = 1+sniff*.098*cos(26*time)
    Tail.rotation.x = .26*reach + .075*sin(5.9*time)
    Tail.rotation.y = .115*sin(time*5.3)*(.34+stride)
    const blink = ((time+1.9)%5.1)
    eyes.visible = glints.visible = blink > .085

    for (const {sign, ear, tip, arm, paw, thigh, hock} of legs) {
      const flick = exp(-((time%6.8 - (sign>0 ? 2.2 : 4.5))**2)*15)
      const lag = run*sin(phase*2*PI-.45)
      ear.rotation.set(
        -.122-.42*reach-.21*stride+.115*lag+.034*sin(time*2.2+sign),
        sign*(.078+.49*flick+.061*sin(time*1.86+sign)),
        sign*(-.032-.21*flick-.046*sin(time*2.45+sign))
      )
      tip.rotation.x = -.058-.21*reach+.094*lag
      tip.rotation.z = sign*.119*flick*sin(18*time)
      const fore = reach*(.485+.265*sin(t*2*PI)+.1*sign*(t-.47))
      arm.rotation.x = -fore+.118*flex
      paw.rotation.x = fore*.64+.11*reach
      thigh.position.z = -.113-.082*reach
      thigh.rotation.x = reach*.745-.075*flex
      hock.rotation.x = -reach*.365-.055*flex
    }
  }
  update(0, 0)
  function dispose() {
    root.removeFromParent()
    coat.skeleton.dispose()
    for (const mesh of [eyes, glints, lines]) {
      mesh.dispose?.()
      mesh.geometry.dispose()
      mesh.material.dispose()
    }
  }
  return { root, update, dispose }
}
