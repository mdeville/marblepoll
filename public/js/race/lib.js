// BabylonJS (rendering, vector maths) and cannon.js (physics) are loaded by race.html as plain scripts.
// pages/race.js checks that both arrived before it imports anything that reaches this file.
export const BABYLON = window.BABYLON, CANNON = window.CANNON;
export const V3 = BABYLON.Vector3, Q = BABYLON.Quaternion, C3 = BABYLON.Color3;
export const UP = V3.Up();
export const TAU = Math.PI * 2;
