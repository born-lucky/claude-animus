(()=>{const kt=window.__kt;if(!kt)return 'no stage';const s=kt.scene().value||kt.scene();let n=0;s.traverse(o=>{if(o.name==='kotone-can'&&o.parent){o.parent.remove(o);n++}});return 'removed '+n})()
