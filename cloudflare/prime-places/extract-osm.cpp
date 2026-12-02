// Sparse reference extraction: osmium-tool's dense ID bitsets are too large for a phone.
// Three streaming PBF passes, bounded by selected ways/nodes rather than the largest OSM ID.
#include <osmium/io/pbf_input.hpp>
#include <osmium/io/pbf_output.hpp>
#include <osmium/io/reader.hpp>
#include <osmium/io/writer.hpp>
#include <osmium/builder/osm_object_builder.hpp>
#include <unordered_set>
#include <string>
#include <cstring>
#include <iostream>
using Id=osmium::object_id_type;
bool has(const osmium::TagList& tags,const char* key){auto v=tags[key];return v&&*v;}
bool candidate(const osmium::TagList& t){
  if(has(t,"addr:housenumber")&&has(t,"addr:street"))return true;
  if(!has(t,"name"))return false;
  for(auto key:{"shop","amenity","office","tourism","craft","leisure","healthcare","place","highway"})if(has(t,key))return true;
  return false;
}
int main(int argc,char** argv){
 try {
  if(argc!=3)throw std::runtime_error("Usage: extract-osm input.pbf output-directory");
  const std::string input=argv[1],out=argv[2];
  std::unordered_set<Id> ways,nodes;
  osmium::memory::Buffer relations{1024*1024,osmium::memory::Buffer::auto_grow::yes};
  {
   osmium::io::Reader reader{input,osmium::osm_entity_bits::relation};
   while(auto buffer=reader.read())for(const auto& r:buffer.select<osmium::Relation>()){
    const char* level=r.tags()["admin_level"];
    if(!level||(std::strcmp(level,"3")&&std::strcmp(level,"4")&&std::strcmp(level,"6"))||!has(r.tags(),"name"))continue;
    {
     osmium::builder::RelationBuilder b{relations};b.set_id(r.id());
     {osmium::builder::RelationMemberListBuilder members{relations,&b};
      for(const auto& m:r.members())if(m.type()==osmium::item_type::way&&(!std::strcmp(m.role(),"outer")||!std::strcmp(m.role(),"inner")||!std::strcmp(m.role(),""))){members.add_member(m.type(),m.ref(),m.role());ways.insert(m.ref());}}
     {osmium::builder::TagListBuilder tags{relations,&b};for(const auto& tag:r.tags())tags.add_tag(tag.key(),tag.value());}
    }
    relations.commit();
   }
   reader.close();
  }
  {osmium::io::Writer writer{out+"/selected-relations.osm.pbf",osmium::io::overwrite::allow};writer(std::move(relations));writer.close();}
  std::cerr<<"Boundary way references: "<<ways.size()<<'\n';
  {
   osmium::io::Reader reader{input,osmium::osm_entity_bits::way};
   osmium::io::Writer writer{out+"/selected-ways.osm.pbf",osmium::io::overwrite::allow};
   while(auto buffer=reader.read())for(const auto& w:buffer.select<osmium::Way>()){
    if(!ways.count(w.id())&&!candidate(w.tags()))continue;
    for(const auto& n:w.nodes())nodes.insert(n.ref());
    writer(w);
   }
   reader.close();writer.close();
  }
  ways.clear();ways.rehash(0);
  std::cerr<<"Selected node references: "<<nodes.size()<<'\n';
  {
   osmium::io::Reader reader{input,osmium::osm_entity_bits::node};
   osmium::io::Writer writer{out+"/selected-nodes.osm.pbf",osmium::io::overwrite::allow};
   while(auto buffer=reader.read())for(const auto& n:buffer.select<osmium::Node>())if(nodes.count(n.id())||candidate(n.tags()))writer(n);
   reader.close();writer.close();
  }
  std::cerr<<"Sparse extraction complete.\n";
 }catch(const std::exception& e){std::cerr<<e.what()<<'\n';return 1;}
}
