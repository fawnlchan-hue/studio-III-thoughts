import * as THREE from 'three';

const material = (color, roughness = .65) => new THREE.MeshStandardMaterial({
  color, roughness, side: THREE.DoubleSide, userData: { keepStudyColor: true },
});

export const casinoAsset = 'obj-11cec8b9-30bb-49b6-b9cf-de714996fdcb';

export function designCasinoFinishes(asset) {
  const finishes = {
    standardSurface1SG: material('#f7f4ec'),
    initialShadingGroup: material('#b9b3aa'),
    lambert14SG: material('#e9e6dc'),
    lambert13SG: material('#57646e'),
    blinn1SG: material('#7290a1', .26),
  };
  asset.source.traverse(node => {
    if (!node.isMesh) return;
    const finish = source => finishes[source.name] ?? source;
    node.material = Array.isArray(node.material) ? node.material.map(finish) : finish(node.material);
  });
}
