const M=require('./mapper.js'); const assert=require('assert');
// parse
assert.deepStrictEqual(M.parseList('<urlset><url><loc>https://a.com/x?a=1&amp;b=2</loc></url><url><loc>https://a.com/y/</loc></url></urlset>'),['https://a.com/x?a=1&b=2','https://a.com/y/']);
assert.deepStrictEqual(M.parseList('url,traffic\nhttps://a.com/a.html,5\n# c\n\n/b.php;1\nhttps://a.com/a.html'),['https://a.com/a.html','/b.php']);
const oldU=['https://old.com/about-us.html','https://old.com/blog/2019/my-first-post/','https://old.com/services/web-design','https://old.com/contact.php','https://old.com/','https://old.com/random-thing','https://old.com/products?id=3','https://old.com/same'];
const newU=['https://new.com/about-us/','https://new.com/blog/my-first-post/','https://new.com/web-design-services/','https://new.com/contact/','https://new.com/','https://new.com/same'];
const r=M.match(oldU,newU,{});
const by=Object.fromEntries(r.map(x=>[x.old,x]));
assert.equal(by['https://old.com/about-us.html'].target,'https://new.com/about-us/');
assert.equal(by['https://old.com/about-us.html'].method,'exact path');
assert.equal(by['https://old.com/blog/2019/my-first-post/'].target,'https://new.com/blog/my-first-post/');
assert.equal(by['https://old.com/contact.php'].target,'https://new.com/contact/');
assert.equal(by['https://old.com/services/web-design'].target,'https://new.com/web-design-services/');
assert.equal(by['https://old.com/'].skip,true);
assert.equal(by['https://old.com/random-thing'].target,'');
assert.equal(M.match(['https://old.com/random-thing'],newU,{fallback:'/'})[0].method,'fallback');
const rules=M.rules(r,{});
assert(!rules.find(x=>x.old==='https://old.com/'));

assert(rules.find(x=>x.old==='https://old.com/same'),'cross-domain same path is kept');
// same-domain
const r2=M.match(['https://a.com/same','https://a.com/old.html'],['https://a.com/same','https://a.com/old/'],{});
const ru2=M.rules(r2,{});
assert.equal(ru2.length,1); assert.equal(ru2[0].oldPath,'/old.html');
const ht=M.htaccess(ru2,false);
assert(ht.includes('RewriteRule ^old\\.html/?$ /old/ [R=301,L]'),ht);
assert(M.nginx(ru2,false).includes('location = /old.html { return 301 /old/; }'));
assert(M.netlify(ru2,false).includes('/old.html /old/ 301'));
assert(M.htaccess(rules,true).includes('https://new.com/about-us/'));
// query rule
const q=M.match(['https://a.com/products?id=3'],['https://a.com/shop/widget/'],{fallback:'/shop/'});
const qr=M.rules(q,{});
assert(M.htaccess(qr,false).includes('RewriteCond %{QUERY_STRING} ^id=3$'));
// csv injection
assert(M.csv([{old:'=cmd',target:'/x',confidence:1,method:'a,b'}]).includes("'=cmd"));
// chains/loops
const pr=M.problems([{oldPath:'/a',target:'/b',targetPath:'/b',old:'/a'},{oldPath:'/b',target:'/c',targetPath:'/c',old:'/b'},{oldPath:'/z',target:'/z/',targetPath:'/z/',old:'/z'}]);
assert(pr.find(x=>x.type==='chain'&&x.path==='/a'));
assert(pr.find(x=>x.type==='loop'&&x.path==='/z'));
// big run
const big=[],bn=[];for(let i=0;i<3000;i++){big.push('https://o.com/p'+i+'-item.html');bn.push('https://n.com/item/p'+i+'-item/');}
const t=Date.now();const br=M.match(big,bn,{});assert(br.every(x=>x.target));console.log('3000 urls ms',Date.now()-t);
console.log('all tests passed');
