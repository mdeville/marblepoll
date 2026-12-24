// Race page (/p/<id>/race): start only if the 3D library loaded from its CDN.
if (window.BABYLON) import('../race/main.js');
else document.getElementById('error').style.display = 'grid';
