// Node.js のバージョン確認（古い Node.js でもエラーにならないよう、古い書き方で書いている）
var need = [22, 13]
var cur = process.versions.node.split('.').map(Number)
var ok = cur[0] > need[0] || (cur[0] === need[0] && cur[1] >= need[1])
if (!ok) {
  console.error('')
  console.error('========================================================')
  console.error(' Node.js のバージョンが古いため、このアプリは動きません。')
  console.error('   今のバージョン : v' + process.versions.node)
  console.error('   必要なバージョン: v' + need.join('.') + ' 以上（Node.js 22 LTS を推奨）')
  console.error('')
  console.error(' Node.js 22 を入れてから、もう一度実行してください：')
  console.error('   Windows / Mac : https://nodejs.org/ja から「LTS」をダウンロード')
  console.error('   Ubuntu        : deploy/README.md の「2. サーバーに必要なものを入れる」')
  console.error(' 入れ直したら、このフォルダで npm install をやり直してください。')
  console.error('========================================================')
  console.error('')
  process.exit(1)
}
