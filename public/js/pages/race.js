// Race page (/p/<id>/race): start the race only if both 3D libraries loaded from their CDN.
if (window.BABYLON && window.CANNON) import('../race/main.js');
else document.getElementById('error').style.display = 'grid';
