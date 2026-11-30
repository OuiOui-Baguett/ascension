// VFX.LAB attend un THREE global (il a été écrit pour un <script> three.min.js) : on lui prête le nôtre.
import * as THREE from 'three';
(window as unknown as { THREE: typeof THREE }).THREE = THREE;
