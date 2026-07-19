import * as CANNON from 'cannon-es';
import { PHYS } from './config.js';

export const GROUP = {
  STATIC: 1,
  AGENT: 2,
  DEBRIS: 4,
  GRENADE: 8,
};

export function createWorld() {
  const world = new CANNON.World({ gravity: new CANNON.Vec3(0, PHYS.gravity, 0) });
  world.broadphase = new CANNON.SAPBroadphase(world);
  world.allowSleep = true;
  world.solver.iterations = 8;
  world.defaultContactMaterial.friction = 0.4;

  const matStatic = new CANNON.Material('static');
  const matAgent = new CANNON.Material('agent');
  const matDebris = new CANNON.Material('debris');
  const matGrenade = new CANNON.Material('grenade');

  world.addContactMaterial(new CANNON.ContactMaterial(matAgent, matStatic, { friction: 0.0, restitution: 0.0 }));
  world.addContactMaterial(new CANNON.ContactMaterial(matAgent, matAgent, { friction: 0.0, restitution: 0.0 }));
  world.addContactMaterial(new CANNON.ContactMaterial(matDebris, matStatic, { friction: 0.55, restitution: 0.25 }));
  world.addContactMaterial(new CANNON.ContactMaterial(matDebris, matDebris, { friction: 0.4, restitution: 0.2 }));
  world.addContactMaterial(new CANNON.ContactMaterial(matGrenade, matStatic, { friction: 0.3, restitution: 0.45 }));
  world.addContactMaterial(new CANNON.ContactMaterial(matGrenade, matDebris, { friction: 0.3, restitution: 0.4 }));

  world.matStatic = matStatic;
  world.matAgent = matAgent;
  world.matDebris = matDebris;
  world.matGrenade = matGrenade;
  return world;
}

export function makeStaticBox(world, halfExtents, position, quaternion = null) {
  const body = new CANNON.Body({
    type: CANNON.Body.STATIC,
    material: world.matStatic,
    shape: new CANNON.Box(new CANNON.Vec3(halfExtents[0], halfExtents[1], halfExtents[2])),
    position: new CANNON.Vec3(position[0], position[1], position[2]),
    collisionFilterGroup: GROUP.STATIC,
    collisionFilterMask: GROUP.AGENT | GROUP.DEBRIS | GROUP.GRENADE, // no STATIC (see destruction.js)
  });
  if (quaternion) body.quaternion.copy(quaternion);
  world.addBody(body);
  return body;
}

export function makeAgentBody(world, position, radius = PHYS.agentRadius) {
  const body = new CANNON.Body({
    mass: 80,
    material: world.matAgent,
    shape: new CANNON.Sphere(radius),
    position: new CANNON.Vec3(position[0], position[1], position[2]),
    collisionFilterGroup: GROUP.AGENT,
    collisionFilterMask: GROUP.STATIC | GROUP.AGENT,
    linearDamping: 0.0,
    angularDamping: 1.0,
    fixedRotation: true,
  });
  body.allowSleep = false;
  world.addBody(body);
  return body;
}

// Raycast helper against static world + agents (for bullets & LOS).
// NOTE: returns a SHARED result object — consume .hasHit/.body/.hitPointWorld immediately.
const _from = new CANNON.Vec3();
const _to = new CANNON.Vec3();
const _sharedResult = new CANNON.RaycastResult();
const _dir = new CANNON.Vec3();
export function raycast(world, from, to, { hitAgents = true, skipBody = null } = {}) {
  _from.set(from.x, from.y, from.z);
  _to.set(to.x, to.y, to.z);
  const result = _sharedResult;
  result.reset();
  const mask = GROUP.STATIC | (hitAgents ? GROUP.AGENT : 0);
  world.raycastClosest(_from, _to, { collisionFilterMask: mask, skipBackfaces: true }, result);
  if (result.hasHit && skipBody && result.body === skipBody) {
    // rare: re-cast skipping self by nudging start
    result.reset();
    _dir.copy(_to).vsub(_from).normalize();
    _from.vadd(_dir.scale(0.6), _from);
    world.raycastClosest(_from, _to, { collisionFilterMask: mask, skipBackfaces: true }, result);
  }
  return result;
}
