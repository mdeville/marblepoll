// Dimensions of the track and its marbles, in world units, and the physics time step.
export const R = 0.25;           // marble radius
export const W = 3.0;            // lane inner width (every module starts and ends on it): six marbles abreast
export const WALL_T = 0.15, WALL_H = 0.6, FLOOR_T = 0.15, EXT = 0.3;
export const PEN_W = 8, PEN_L = 7, PEN_SLOPE = 0.1, PEN_H = 1.6;         // start pen
export const FIN_H = 8, FIN_LEN = 9.6, PITCH = 1.6;         // finish peg board
export const STEP = 1 / 150;     // seconds per physics step
export const FPS = 30;           // recorded frames per second; must divide the steps per second
